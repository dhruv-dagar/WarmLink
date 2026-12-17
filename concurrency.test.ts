import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { app, change, openDb } from "./app.ts";
import { inventory } from "./storage.ts";
import { alternative, type Availability } from "./matching.ts";
import { runRace } from "./race.ts";

const request = {
  action: "request",
  site: "yamuna",
  size: 4,
  family: true,
  origin: 0,
};
const approve = { action: "approve", id: 1 };
const key = "approval-1";

test("key and result persist across restarts and altered or unauthorised replays are refused", (t) => {
  const dir = mkdtempSync(tmpdir() + "/warm-receipts-");
  let db = openDb(dir + "/app.sqlite");
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  change(db, 1, request, "request-1");
  change(db, 2, approve, key);
  db.close();
  db = openDb(dir + "/app.sqlite");
  assert.deepEqual(change(db, 1, request, "request-1"), {
    id: 1,
    event: "Pending",
    replayed: true,
  });
  assert.deepEqual(change(db, 2, approve, key), {
    id: 1,
    event: "Held",
    replayed: true,
  });
  assert.throws(
    () => change(db, 1, { ...request, size: 1 }, "request-1"),
    /different/,
  );
  assert.throws(() => change(db, 3, approve, key), /assigned/);
  assert.equal(db.prepare("SELECT * FROM history").all().length, 2);
  change(db, 4, { action: "reset" }, "reset-demo");
  change(db, 1, request, "request-2");
  assert.equal(change(db, 4, { action: "reset" }, "reset-demo").replayed, true);
  assert.equal(db.prepare("SELECT * FROM stays").all().length, 1);
});
test("forced receipt failure rolls back hold, capacity and history together", (t) => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  change(db, 1, request);
  db.exec(
    "CREATE TRIGGER forced BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'injected'); END",
  );
  assert.throws(() => change(db, 2, approve, key), /injected/);
  assert.equal(
    db.prepare("SELECT free FROM availability WHERE site='yamuna'").get()?.free,
    5,
  );
  assert.equal(db.prepare("SELECT status FROM stays").get()?.status, "Pending");
  assert.equal(db.prepare("SELECT * FROM history").all().length, 1);
  db.exec("DROP TRIGGER forced");
  assert.equal(change(db, 2, approve, key).event, "Held");
});
test("conflict receipt and history survive retries, and alternative respects group requirements", (t) => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  change(db, 1, request);
  change(db, 1, request);
  change(db, 2, approve, key);
  const second = { ...approve, id: 2 };
  assert.equal(change(db, 2, second, "approval-2").event, "Conflict");
  assert.equal(change(db, 2, second, "approval-2").replayed, true);
  assert.equal(
    db.prepare("SELECT * FROM history WHERE event='Conflict'").all().length,
    1,
  );
  const sites = db.prepare(inventory).all() as Availability[];
  assert.equal(
    alternative(sites, { ...request, family: 1 }, Date.now())?.site,
    "ridge",
  );
  assert.equal(
    alternative(sites, { ...request, family: 0 }, Date.now())?.site,
    "gulmohar",
  );
  assert.equal(
    alternative(sites, { ...request, family: 0 }, Date.now() + 3600000),
    null,
  );
});
for (const scenario of ["compete", "fit", "duplicate"] as const) {
  test("independent SQLite connections: " + scenario, async (t) => {
    const rounds = scenario === "compete" ? 100 : 1;
    const run = await runRace(rounds, scenario);
    t.after(() => run.dispose());
    const { result } = run;
    assert.equal(result.rounds, rounds);
    assert.equal(result.passed, rounds);
    assert.equal(result.overbooked, 0);
    assert.equal(result.remaining, scenario === "fit" ? 0 : 1);
    assert.equal(result.replays, Number(scenario === "duplicate"));
    if (scenario === "compete") {
      assert.equal(result.holds, 100);
      assert.equal(result.conflicts, 100);
      assert.equal(result.fallback?.site, "ridge");
    }
    assert.ok(run.replay().unchanged);
    assert.ok(run.replay().unchanged);
  });
}
test("desk HTTP requests require a key and handle concurrent duplicates and capacity conflicts", async (t) => {
  const db = openDb(":memory:");
  const server = app(db).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    db.close();
  });
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const url = "http://127.0.0.1:" + addr.port;
  const post = (actor: number, input: unknown, token?: string) =>
    fetch(url + "/api/desk", {
      method: "POST",
      headers: {
        "x-demo-role": String(actor),
        ...(token ? { "Idempotency-Key": token } : {}),
      },
      body: JSON.stringify(input),
    });
  assert.equal((await post(1, request)).status, 400);
  assert.equal((await post(1, request, "bad")).status, 400);
  const calls = await Promise.all(
    Array.from(
      { length: 10 },
      async () => await (await post(1, request, "new-stay")).json(),
    ),
  );
  assert.equal(calls.filter((d) => d.receipt.replayed).length, 9);
  assert.equal(
    (await post(1, { ...request, size: 2 }, "new-stay")).status,
    409,
  );
  await post(1, request, "next-stay");
  const results = await Promise.all([
    post(2, approve, key),
    post(2, { ...approve, id: 2 }, "approval-2"),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const conflict = await results.find((r) => r.status === 409)!.json();
  assert.equal(conflict.receipt.event, "Conflict");
  assert.equal(
    conflict.sites.find((s: Availability) => s.site === "yamuna").free,
    1,
  );
  assert.equal(
    (
      await fetch(url + "/api/race", {
        method: "POST",
        headers: { "x-demo-role": "1" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(url + "/api/race", {
        method: "POST",
        headers: { "x-demo-role": "4", "x-race-mode": "replay" },
      })
    ).status,
    409,
  );
});
