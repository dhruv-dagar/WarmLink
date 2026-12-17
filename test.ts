import { test } from "node:test";
import assert from "node:assert/strict";
import { app, canConfirm, openDb } from "./app.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";

for (const [id, site, expected] of [
  [1, "yamuna", false],
  [2, "yamuna", true],
  [3, "yamuna", false],
  [4, "yamuna", false],
  [3, "ridge", true],
  [999, "ridge", false],
] as const) {
  test("actor " + id + " on " + site + " expects " + expected, () => {
    const db = openDb(":memory:");
    assert.equal(canConfirm(db, id, site), expected);
    db.close();
  });
}
test("SQLite persists changes without reseeding over them", () => {
  const dir = mkdtempSync(tmpdir() + "/warmlink-");
  const path = dir + "/test.sqlite";
  let db = openDb(path);
  db.exec("UPDATE actors SET site='ridge' WHERE id=2");
  db.close();
  db = openDb(path);
  assert.equal(canConfirm(db, 2, "yamuna"), false);
  assert.equal(canConfirm(db, 2, "ridge"), true);
  db.close();
  rmSync(dir, { recursive: true });
});
test("read-only health API and private file isolation", async (t) => {
  const db = openDb(":memory:");
  const server = app(db).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    db.close();
  });
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const base = "http://127.0.0.1:" + addr.port;
  const { checks } = await (await fetch(base + "/api/health")).json();
  assert.deepEqual(
    checks.map((x: { decision: string }) => x.decision),
    ["Deny", "Allow", "Deny", "Deny"],
  );
  assert.equal(
    (await fetch(base + "/api/health", { method: "POST" })).status,
    405,
  );
  assert.equal((await fetch(base + "/demo.sqlite")).status, 404);
});
import { change } from "./app.ts";
for (const scenario of [
  "approval",
  "decline",
  "permissions",
  "validation",
  "capacity",
  "reset",
]) {
  test(scenario, (t) => {
    const db = openDb(":memory:");
    t.after(() => db.close());
    const free = () =>
      db.prepare("select free from availability where site='yamuna'").get()!
        .free;
    const submit = (size: number) =>
      change(db, 1, { action: "request", site: "yamuna", size });
    const act = (actor: number, action: string, id = 1) =>
      change(db, actor, { action, id });
    submit(4);
    assert.equal(free(), 5);
    switch (scenario) {
      case "approval":
        act(2, "approve");
        assert.equal(free(), 1);
        act(2, "arrive");
        assert.throws(() => act(2, "approve"));
        assert.equal(free(), 1);
        break;
      case "decline":
        act(2, "decline");
        assert.throws(() => act(2, "approve"));
        assert.equal(free(), 5);
        break;
      case "permissions":
        for (const a of [1, 3, 4])
          assert.throws(() => act(a, "approve"), /assigned/);
        assert.equal(free(), 5);
        break;
      case "validation":
        for (const n of [0, -1, 1.5, 6]) assert.throws(() => submit(n));
        assert.equal(db.prepare("select * from history").all().length, 1);
        break;
      case "capacity":
        submit(4);
        act(2, "approve");
        assert.throws(() => act(2, "approve", 2), /capacity/);
        assert.equal(free(), 1);
        break;
      case "reset":
        act(2, "approve");
        act(4, "reset");
        assert.equal(free(), 5);
        assert.equal(db.prepare("select * from history").all().length, 0);
    }
  });
}
