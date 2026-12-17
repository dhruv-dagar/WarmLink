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
