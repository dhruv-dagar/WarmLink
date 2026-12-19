import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { type DatabaseSync } from "node:sqlite";
import { openDb, change, inventory } from "./storage.ts";
import { holdMs, clock, sweep, minute } from "./clock.ts";
import { warning } from "./matching.ts";
import {
  firstBucket,
  overview,
  series,
  heat,
  type TrendPoint,
} from "./overview.ts";
import { app, demandHistory } from "./app.ts";

function file(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "warmlink-recovery-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "test.sqlite");
}
function desk(t: TestContext, path = ":memory:") {
  const db = openDb(path);
  t.after(() => db.close());
  return db;
}
function request(db: DatabaseSync) {
  return change(db, 1, {
    action: "request",
    size: 4,
    family: true,
    site: "yamuna",
    origin: 0,
  }).id!;
}
function hold(db: DatabaseSync) {
  const id = request(db);
  assert.equal(
    change(db, 2, { action: "approve", id }, "approve_" + id).event,
    "Held",
  );
  return id;
}
function availability(db: DatabaseSync, site = "yamuna") {
  return db.prepare(inventory + " WHERE a.site=?").get(site)!;
}
function stay(db: DatabaseSync, id: number) {
  return db.prepare("SELECT * FROM stays WHERE id=?").get(id)!;
}
function releases(db: DatabaseSync, id: number) {
  return db
    .prepare(
      "SELECT event,at FROM history WHERE stay=? AND event IN ('Expired','Cancelled','Checked out')",
    )
    .all(id);
}
test("check-in 1 ms before deadline survives expiry and checkout releases exactly once", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const db = desk(t),
    id = hold(db);
  now += holdMs - 1;
  change(db, 2, { action: "arrive", id });
  now += 3 * holdMs;
  sweep(db);
  assert.equal(availability(db).free, 1);
  for (const actor of [1, 3, 4])
    assert.throws(
      () => change(db, actor, { action: "checkout", id }),
      /assigned operator/,
    );
  assert.throws(
    () => change(db, 1, { action: "cancel", id }),
    /Invalid status/,
  );
  const op = { action: "checkout", id };
  change(db, 2, op, "checkout_1");
  assert.ok(change(db, 2, op, "checkout_1").replayed);
  assert.throws(() => change(db, 2, op), /Invalid status/);
  assert.equal(availability(db).free, 5);
  assert.equal(releases(db, id).length, 1);
});
test("at deadline late check-in fails, expiry persists even on rejection and replay", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const db = desk(t),
    id = hold(db);
  now += holdMs;
  assert.throws(() => change(db, 2, { action: "arrive", id }), /expired/);
  assert.equal(stay(db, id).status, "Expired");
  assert.equal(availability(db).free, 5);
  assert.ok(change(db, 2, { action: "approve", id }, "approve_" + id).replayed);
  sweep(db);
  assert.equal(releases(db, id).length, 1);
  assert.equal(releases(db, id)[0].at, now);
  assert.equal(availability(db).free, 5);
});
test("desk reads expire overdue holds without waiting for a background tick", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const db = desk(t),
    id = hold(db);
  const server = app(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    now += holdMs;
    const res = await fetch("http://127.0.0.1:" + addr.port + "/api/desk", {
      headers: { "x-demo-role": "4" },
    });
    const data = await res.json();
    assert.equal(data.rows[0].status, "Expired");
    assert.equal(data.events[0].label, "System");
    assert.equal(releases(db, id).length, 1);
  } finally {
    server.close();
    await once(server, "close");
  }
});
test("Stage 4 hold gets grace only once, restart honours the offset and releases missed expiry", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const path = file(t);
  let db = openDb(path);
  const id = hold(db);
  db.exec("DROP INDEX due_holds; ALTER TABLE stays DROP COLUMN expires");
  db.close();
  now += 90 * minute;
  db = openDb(path);
  const deadline = now + holdMs;
  assert.equal(stay(db, id).expires, deadline);
  change(db, 4, { action: "advance", minutes: 5 });
  db.close();
  now += 9 * minute;
  db = openDb(path);
  assert.equal(clock(db).offset, 5);
  assert.equal(stay(db, id).expires, deadline);
  assert.equal(availability(db).free, 1);
  db.close();
  now += 2 * minute;
  db = desk(t, path);
  assert.equal(availability(db).free, 5);
  assert.equal(releases(db, id)[0].at, deadline);
});
test("volunteer or assigned operator can cancel pending or held requests once", (t) => {
  const db = desk(t);
  for (const actor of [1, 2])
    for (const start of [request, hold]) {
      const id = start(db),
        op = { action: "cancel", id };
      for (const other of [3, 4])
        assert.throws(() => change(db, other, op), /assigned operator/);
      change(db, actor, op, "cancel__" + id);
      assert.ok(change(db, actor, op, "cancel__" + id).replayed);
      assert.throws(() => change(db, actor, op), /Invalid status/);
      assert.equal(availability(db).free, 5);
      assert.equal(releases(db, id).length, 1);
    }
});
async function concurrent(
  path: string,
  commands: { actor: number; operation: Record<string, unknown> }[],
) {
  const gate = new Int32Array(new SharedArrayBuffer(4));
  const workers = commands.map(
    () =>
      new Worker(new URL("./race-worker.ts", import.meta.url), {
        workerData: { path },
      }),
  );
  try {
    await Promise.all(
      workers.map(async (w, i) => {
        const ready = once(w, "message");
        w.postMessage({
          gate,
          ...commands[i],
        });
        assert.deepEqual(await ready, ["ready"]);
      }),
    );
    const responses = workers.map((w) => once(w, "message"));
    Atomics.store(gate, 0, 1);
    Atomics.notify(gate, 0);
    return await Promise.all(responses);
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
}
test("cancellation races expiry on separate SQLite connections, yielding one release", async (t) => {
  const path = file(t),
    db = desk(t, path),
    id = hold(db);
  const [[cancel], [advance]] = await concurrent(path, [
    { actor: 1, operation: { action: "cancel", id } },
    { actor: 4, operation: { action: "advance", minutes: 15 } },
  ]);
  assert.match(advance.event, /Advanced/);
  assert.equal(
    stay(db, id).status,
    cancel.error === 409 ? "Expired" : "Cancelled",
  );
  assert.equal(releases(db, id).length, 1);
  assert.equal(availability(db).free, 5);
});
test("clock is coordinator-only, bounded, retry-safe and reset restores reports", (t) => {
  const db = desk(t);
  const advance = { action: "advance", minutes: 60 };
  assert.throws(() => change(db, 2, advance), /coordinator/);
  for (const minutes of [-5, 0, "5", 1.5, 100])
    assert.throws(() => change(db, 4, { ...advance, minutes }), /increment/);
  change(db, 4, advance, "advance1");
  assert.ok(change(db, 4, advance, "advance1").replayed);
  assert.throws(
    () => change(db, 4, { ...advance, minutes: 1 }, "advance1"),
    /different details/,
  );
  assert.equal(clock(db).offset, 60);
  assert.throws(() => request(db), /Verification/);
  change(db, 1, { action: "verifyRequest", site: "yamuna" });
  change(db, 4, { action: "reset" });
  assert.equal(availability(db).asked, null);
  assert.equal(clock(db).offset, 0);
  assert.ok(request(db));
});
test("warnings begin at 50 minutes, a verification request alone never restores eligibility", (t) => {
  const db = desk(t);
  const ask = { action: "verifyRequest", site: "yamuna" };
  assert.equal(warning(0, 50 * minute - 1), "");
  assert.equal(warning(0, 50 * minute), "Report expires in 10 min");
  assert.equal(warning(0, 60 * minute), "Verification required");
  assert.throws(() => change(db, 1, ask), /still current/);
  change(db, 4, { action: "advance", minutes: 60 });
  assert.throws(() => change(db, 4, ask), /volunteers/);
  change(db, 1, ask);
  assert.ok(availability(db).asked);
  assert.throws(() => change(db, 1, ask), /already requested/);
  assert.throws(() => request(db), /Verification/);
  const report = { action: "report", site: "yamuna", free: 5 };
  assert.throws(() => change(db, 3, report), /assigned operator/);
  change(db, 2, report);
  assert.equal(availability(db).asked, null);
  assert.ok(request(db));
});
for (const status of ["Conflict", "Expired", "Declined"])
  test(
    status +
      " reranks and links one pending follow-up with the original family constraints",
    (t) => {
      const db = desk(t),
        id = request(db);
      if (status === "Conflict") hold(db);
      change(db, 2, {
        action: status === "Declined" ? "decline" : "approve",
        id,
      });
      if (status === "Expired")
        change(db, 4, { action: "advance", minutes: 15 });
      assert.equal(stay(db, id).status, status);
      const next = { action: "reassign", id, site: "ridge" };
      assert.throws(() => change(db, 2, next), /volunteers/);
      assert.throws(
        () => change(db, 1, { ...next, site: "gulmohar" }),
        /recommendation changed/,
      );
      const follow = change(db, 1, next, "follow_up").id!;
      assert.equal(stay(db, follow).replaces, id);
      assert.equal(stay(db, follow).family, 1);
      assert.equal(stay(db, follow).size, 4);
      assert.equal(stay(db, follow).status, "Pending");
      assert.equal(availability(db, "ridge").free, 8);
      assert.equal(change(db, 1, next, "follow_up").id, follow);
      assert.throws(() => change(db, 1, next), /already follows/);
      assert.throws(
        () => change(db, 2, { action: "approve", id: follow }),
        /assigned operator/,
      );
      change(db, 3, { action: "approve", id: follow });
      assert.equal(availability(db, "ridge").free, 4);
      assert.equal(stay(db, id).status, status);
      change(db, 4, { action: "reset" });
      assert.equal(availability(db, "ridge").free, 8);
    },
  );
test("a newly verified closer alternative requires a new volunteer decision", (t) => {
  const db = desk(t),
    id = request(db);
  change(db, 2, { action: "decline", id });
  change(db, 7, { action: "report", site: "peepal", free: 10 });
  assert.throws(
    () => change(db, 1, { action: "reassign", id, site: "ridge" }),
    /recommendation changed/,
  );
  assert.equal(
    change(db, 1, { action: "reassign", id, site: "peepal" }).event,
    "Pending",
  );
});

import { permitted } from "./storage.ts";

const settings = (capacity: number, closed = false, revision = 0) => ({
  action: "capacity",
  site: "yamuna",
  capacity,
  closed,
  revision,
});

test("Cedar limits settings, extensions and activity to the assigned operator and network actions to the coordinator", (t) => {
  const db = desk(t);
  for (const action of [
    "updateCapacity",
    "closeShelter",
    "extendHold",
    "shelterActivity",
  ] as const) {
    assert.equal(permitted(db, 2, action, "yamuna"), true);
    for (const actor of [1, 3, 4, 999])
      assert.equal(permitted(db, actor, action, "yamuna"), false);
  }
  for (const action of ["viewAnalytics", "runSimulation"] as const) {
    for (const actor of [1, 2, 3, 4, 999])
      assert.equal(permitted(db, actor, action), actor === 4);
  }
  for (const actor of [1, 3, 4])
    assert.throws(() => change(db, actor, settings(3, true)), /assigned/);
  assert.equal(availability(db).free, 5);
});

test("capacity edits reject invalid, stale or conflicting submissions and replay only once", (t) => {
  const db = desk(t);
  for (const bad of [-1, 6, 2.5, NaN])
    assert.throws(() => change(db, 2, settings(bad)), /whole operating/);
  assert.throws(
    () => change(db, 2, { ...settings(3), closed: "no" }),
    /whole operating/,
  );
  const update = settings(3);
  const before = availability(db).reported;
  change(db, 2, update, "capacity1");
  assert.ok(change(db, 2, update, "capacity1").replayed);
  assert.throws(
    () => change(db, 2, settings(3, true), "capacity1"),
    /different details/,
  );
  assert.throws(() => change(db, 2, settings(1)), /settings changed/);
  assert.equal(availability(db).unavailable, 2);
  assert.equal(availability(db).free, 3);
  assert.equal(availability(db).reported, before);
  assert.equal(db.prepare("SELECT * FROM history").all().length, 1);
  assert.throws(() => request(db), /Insufficient/);
  change(db, 2, settings(0, false, 1));
  assert.equal(availability(db).free, 0);
});

test("temporary closure preserves occupancy, blocks new reservations and approvals and reopens at the reduced capacity", (t) => {
  const db = desk(t);
  const pending = request(db),
    id = hold(db);
  assert.throws(() => change(db, 2, settings(3, true)), /already held/);
  change(db, 2, settings(4, true));
  assert.equal(availability(db).free, 0);
  assert.throws(() => request(db), /closed/);
  assert.throws(
    () => change(db, 2, { action: "approve", id: pending }),
    /closed/,
  );
  assert.equal(stay(db, pending).status, "Pending");
  assert.throws(() => change(db, 2, { action: "extend", id }), /Reopen/);
  change(db, 2, { action: "arrive", id });
  assert.equal(availability(db).checked, 4);
  assert.throws(() => change(db, 2, settings(3, false, 1)), /already held/);
  change(db, 2, { action: "checkout", id });
  assert.equal(availability(db).free, 0);
  change(db, 2, settings(4, false, 1));
  assert.equal(availability(db).free, 4);
  assert.equal(change(db, 2, { action: "approve", id: pending }).event, "Held");
});

test("capacity persists across restart, reopening leaves stale reports stale and reset restores the fixture", (t) => {
  const path = file(t),
    first = openDb(path);
  change(first, 2, settings(2, true));
  first.close();
  const db = desk(t, path);
  assert.equal(availability(db).closed, 1);
  change(db, 4, { action: "advance", minutes: 60 });
  assert.throws(
    () => change(db, 1, { action: "verifyRequest", site: "yamuna" }),
    /closed/,
  );
  change(db, 2, settings(2, false, 1));
  assert.throws(
    () => change(db, 1, { action: "request", site: "yamuna", size: 1 }),
    /Verification/,
  );
  change(db, 2, settings(2, true, 2));
  change(db, 4, { action: "reset" });
  assert.equal(availability(db).closed, 0);
  assert.equal(availability(db).free, 5);
  assert.throws(() => change(db, 2, settings(1)), /settings changed/);
});

test("one authorized extension adds a full window to the original deadline and expiry releases exactly once", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const db = desk(t),
    id = hold(db),
    op = { action: "extend", id };
  for (const actor of [1, 3, 4])
    assert.throws(() => change(db, actor, op), /assigned/);
  const deadline = Number(stay(db, id).expires);
  now = deadline - 1;
  change(db, 2, op, "extend_01");
  assert.equal(stay(db, id).expires, deadline + holdMs);
  assert.equal(availability(db).free, 1);
  assert.throws(() => change(db, 2, op), /already extended/);
  now = deadline;
  sweep(db);
  assert.equal(stay(db, id).status, "Held");
  now += holdMs;
  assert.ok(change(db, 2, op, "extend_01").replayed);
  assert.equal(stay(db, id).status, "Expired");
  assert.equal(availability(db).free, 5);
  assert.equal(releases(db, id).length, 1);
});

test("an extension cannot revive a hold at the deadline or bypass an outdated report", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const db = desk(t),
    id = hold(db);
  db.exec("UPDATE reports SET reported=NULL WHERE site='yamuna'");
  assert.throws(() => change(db, 2, { action: "extend", id }), /verify/);
  now += holdMs;
  assert.throws(() => change(db, 2, { action: "extend", id }), /live hold/);
  assert.equal(stay(db, id).status, "Expired");
});

test("shelter activity excludes other sites and network totals are coordinator-only", async (t) => {
  const db = desk(t);
  change(db, 2, settings(4));
  hold(db);
  change(db, 3, { ...settings(6, true), site: "ridge" });
  const server = app(db);
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const read = async (role: number) =>
    (
      await fetch("http://127.0.0.1:" + address.port + "/api/desk", {
        headers: { "x-demo-role": String(role) },
      })
    ).json();
  const operator = await read(2);
  assert.equal(operator.analytics, undefined);
  assert.equal(operator.trends, undefined);
  assert.equal((await read(1)).trends, undefined);
  assert.deepEqual(
    operator.events.map((e: { shelter: string }) => e.shelter),
    ["yamuna", "yamuna", "yamuna"],
  );
  assert.equal((await read(3)).events.length, 1);
  assert.deepEqual((await read(1)).events, []);
  const network = await read(4);
  assert.deepEqual(network.analytics, {
    held: 4,
    checked: 0,
    maintenance: 3,
    closed: 1,
  });
  assert.equal(network.events.length, 4);
  assert.equal(
    network.trends.reduce((sum: number, p: TrendPoint) => sum + p.allocated, 0),
    4,
  );
});

test("competing edits from two sessions cannot overwrite a newer capacity revision", async (t) => {
  const path = file(t),
    db = desk(t, path);
  const results = await concurrent(
    path,
    [2, 3].map((n) => ({ actor: 2, operation: settings(n) })),
  );
  assert.equal(results.filter(([x]) => x.error === 409).length, 1);
  assert.equal(availability(db).revision, 1);
  assert.equal(db.prepare("SELECT * FROM history").all().length, 1);
});

test("a maintenance reduction racing an approval never removes committed places", async (t) => {
  const path = file(t),
    db = desk(t, path),
    id = request(db);
  const [[approval], [edit]] = await concurrent(path, [
    { actor: 2, operation: { action: "approve", id } },
    { actor: 2, operation: settings(3) },
  ]);
  const state = availability(db);
  if (approval.event === "Held") {
    assert.equal(edit.error, 409);
    assert.equal(state.free, 1);
  } else {
    assert.equal(approval.event, "Conflict");
    assert.equal(state.free, 3);
    assert.equal(state.unavailable, 2);
  }
  assert.equal(
    Number(state.free) + Number(state.unavailable) + Number(state.held),
    5,
  );
});

test("verified free excludes closures and stale reports, occupancy counts protected check-ins", () => {
  const now = Date.now();
  const site = { site: "yamuna", free: 1, total: 5, reported: now, held: 4 };
  const result = overview(
    [
      site,
      {
        ...site,
        site: "ridge",
        free: 0,
        closed: 1,
        checked: 2,
        held: 0,
        unavailable: 3,
      },
      {
        ...site,
        site: "peepal",
        free: 5,
        held: 0,
        reported: now - 60 * minute,
      },
      { ...site, site: "neem", free: 5, held: 0, reported: null, asked: now },
    ],
    [],
    now,
  );
  assert.equal(result.free, 1);
  assert.equal(result.verified, 1);
  assert.equal(result.unverified, 2);
  assert.equal(result.operating, 17);
  assert.equal(result.occupancy, 12);
  assert.equal(result.held, 4);
  assert.deepEqual(
    result.alerts.map((a) => a.target),
    ["report-neem", "report-peepal"],
  );
  assert.equal(
    overview([{ ...site, held: 0, free: 0, unavailable: 5 }], [], now)
      .occupancy,
    null,
  );
});

test("heatmap uses operating capacity and gives closure and verification precedence", () => {
  const now = Date.now();
  const site = {
    site: "ridge",
    total: 8,
    unavailable: 2,
    free: 3,
    reported: now,
  };
  assert.equal(heat(site, now), "open");
  assert.equal(heat({ ...site, free: 2 }, now), "limited");
  assert.equal(heat({ ...site, free: 0 }, now), "full");
  assert.equal(heat({ ...site, free: 0, reported: null }, now), "unverified");
  assert.equal(heat({ ...site, reported: null, closed: 1 }, now), "closed");
});

test("urgent holds come first by deadline, resolved conflicts and cancellations drop out", () => {
  const now = Date.now();
  const row = {
    site: "yamuna",
    size: 4,
    status: "Held",
    redirected: 0,
    expires: now + 5 * minute,
  };
  const result = overview(
    [{ site: "yamuna", total: 5, free: 1, reported: now }],
    [
      { ...row, id: 1, status: "Pending" },
      { ...row, id: 2, status: "Conflict", redirected: 1 },
      { ...row, id: 3, status: "Expired" },
      { ...row, id: 4, status: "Cancelled" },
      { ...row, id: 5 },
      { ...row, id: 6, expires: now + 1 },
      { ...row, id: 7, expires: now + 5 * minute + 1 },
      { ...row, id: 8, expires: now },
      { ...row, id: 9, status: "Declined" },
    ],
    now,
  );
  assert.equal(result.pending, 1);
  assert.equal(result.expiring, 2);
  assert.equal(result.unfulfilled, 2);
  assert.deepEqual(
    result.alerts.map((a) => a.target),
    [6, 5, 1, 3, 9].map((id) => "request-" + id),
  );
});

test("hourly and ten-minute charts roll over at IST midnight and exclude future data", () => {
  const now = Date.parse("2026-12-19T00:00:00+05:30");
  const start = now - 5 * 60 * minute;
  assert.equal(firstBucket(now, 60 * minute), start);
  const points = [start - 1, start, now - 1, now, now + 1].map((start) => ({
    start,
    requested: 4,
    allocated: 0,
  }));
  assert.deepEqual(
    series(points, now, 60).map((p) => p.requested),
    [4, 0, 0, 0, 4, 4],
  );
  assert.deepEqual(
    series(points, now, 10).map((p) => p.requested),
    [0, 0, 0, 0, 4, 4],
  );
});

test("follow-up demand, approval retries, extensions and check-in do not double count places", (t) => {
  let now = Date.parse("2026-12-19T10:59:59.999+05:30");
  t.mock.method(Date, "now", () => now);
  const db = desk(t);
  const original = request(db);
  change(db, 2, { action: "decline", id: original });
  now++;
  const id = change(db, 1, {
    action: "reassign",
    id: original,
    site: "ridge",
  }).id!;
  const approve = { action: "approve", id };
  change(db, 3, approve, "ridge_approve");
  assert.ok(change(db, 3, approve, "ridge_approve").replayed);
  change(db, 3, { action: "extend", id });
  change(db, 3, { action: "arrive", id });
  const data = demandHistory(db, now);
  assert.deepEqual(series(data, now, 60).slice(-2), [
    { start: now - 60 * minute, requested: 4, allocated: 0 },
    { start: now, requested: 0, allocated: 4 },
  ]);
});

test("trend query groups beyond the activity limit, bounds both ends and clears on reset", (t) => {
  const end = Date.parse("2026-12-19T12:00:00+05:30");
  const first = firstBucket(end, 60 * minute);
  let now = first - 1;
  t.mock.method(Date, "now", () => now);
  const db = desk(t);
  request(db);
  for (let i = 0; i < 32; i++) {
    now++;
    request(db);
  }
  now = end + 1;
  change(db, 2, { action: "report", site: "yamuna", free: 5 });
  request(db);
  assert.deepEqual(
    demandHistory(db, end).map((p) => ({ ...p })),
    [{ start: first, requested: 128, allocated: 0 }],
  );
  change(db, 4, { action: "reset" });
  assert.deepEqual(demandHistory(db, now), []);
});
