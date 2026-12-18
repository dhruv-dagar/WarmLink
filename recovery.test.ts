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
import { app } from "./app.ts";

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
test("cancellation races expiry on separate SQLite connections, yielding one release", async (t) => {
  const path = file(t),
    db = desk(t, path),
    id = hold(db);
  const gate = new Int32Array(new SharedArrayBuffer(4));
  const workers = [1, 4].map(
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
          actor: i ? 4 : 1,
          operation: i
            ? { action: "advance", minutes: 15 }
            : { action: "cancel", id },
        });
        assert.deepEqual(await ready, ["ready"]);
      }),
    );
    const responses = workers.map((w) => once(w, "message"));
    Atomics.store(gate, 0, 1);
    Atomics.notify(gate, 0);
    const [[cancel], [advance]] = await Promise.all(responses);
    assert.match(advance.event, /Advanced/);
    assert.equal(
      stay(db, id).status,
      cancel.error === 409 ? "Expired" : "Cancelled",
    );
    assert.equal(releases(db, id).length, 1);
    assert.equal(availability(db).free, 5);
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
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
