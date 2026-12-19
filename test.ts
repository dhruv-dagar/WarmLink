import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptsGzip, app, canConfirm, openDb } from "./app.ts";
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
test("gzip requires explicit support with a positive quality", () => {
  assert.equal(acceptsGzip(), false);
  assert.equal(acceptsGzip("br, deflate"), false);
  assert.equal(acceptsGzip("gzip;q=0, *;q=1"), false);
  assert.equal(acceptsGzip("GZIP; q=0.5, br"), true);
  assert.equal(acceptsGzip("deflate, gzip"), true);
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
  const health = await fetch(base + "/api/health");
  assert.equal(health.headers.get("cache-control"), "no-store");
  const { checks } = await health.json();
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
        assert.equal(act(2, "approve", 2).event, "Conflict");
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

import { catalog, distance, origins, exclusions, rank } from "./matching.ts";
const now = 10_000_000;
const fixtures = catalog.map(({ site, total, age }) => ({
  site,
  total,
  free: total,
  reported: age === null ? null : now - age * 60000,
}));
test("Haversine distance is symmetric and measured in kilometres", () => {
  const a = { lat: 0, lon: 0 },
    b = { lat: 0, lon: 1 };
  assert.equal(distance(a, a), 0);
  assert.equal(distance(a, b), distance(b, a));
  assert.ok(Math.abs(distance(a, b) - 111.195) < 0.001);
});
test("Delhi Gate skips both nearer shelters and keeps the group intact", () => {
  const matches = rank(fixtures.slice(0, 6), origins[0], 4, false, now);
  assert.deepEqual(
    matches.filter((m) => !m.reasons.length).map((m) => m.site),
    ["yamuna", "gulmohar", "ridge"],
  );
  assert.equal(matches[3].reasons[0], "Insufficient capacity");
  assert.equal(matches[4].reasons[0], "Verification required");
  assert.ok(matches[4].km < matches[0].km);
});
test("origin and group size change the top match", () => {
  assert.equal(rank(fixtures, origins[1], 4, false, now)[0].site, "ridge");
  assert.equal(rank(fixtures, origins[0], 2, false, now)[0].site, "lotus");
  assert.equal(rank(fixtures, origins[2], 4, false, now)[0].site, "gulmohar");
  assert.equal(rank(fixtures, origins[2], 4, true, now)[0].site, "yamuna");
});
test("no split or unsuitable suggestion when none can take a group", () => {
  assert.ok(
    rank(fixtures, origins[0], 9, false, now).every((m) => m.reasons.length),
  );
});
test("ties are stable under input reversal", () => {
  const a = fixtures.slice(0, 2);
  const original = catalog[1];
  catalog[1] = { ...original, lat: catalog[0].lat, lon: catalog[0].lon };
  try {
    for (const list of [a, [...a].reverse()])
      assert.equal(rank(list, origins[0], 1, false, now)[0].site, "ridge");
  } finally {
    catalog[1] = original;
  }
});
test("missing, future and hour-old reports require verification", () => {
  const reasons = (reported: number | null) =>
    exclusions({ ...fixtures[0], reported }, 1, false, now);
  for (const report of [null, now + 1, now - 3600000])
    assert.deepEqual(reasons(report), ["Verification required"]);
  assert.deepEqual(reasons(now - 3599999), []);
});
test("server rejects stale, missing and incompatible sites even on direct POST payloads", (t) => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  for (const site of ["peepal", "neem", "gulmohar"])
    assert.throws(
      () => change(db, 1, { action: "request", site, size: 2, family: true }),
      /Verification|family/,
    );
  assert.equal(db.prepare("SELECT * FROM stays").all().length, 0);
});
test("only matching operator can verify the current count and reset restores freshness fixtures", (t) => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  const update = { action: "report", site: "peepal", free: 10 };
  for (const actor of [1, 2, 4, 8])
    assert.throws(() => change(db, actor, update), /assigned/);
  assert.throws(() => change(db, 7, { ...update, free: 8 }), /changed/);
  change(db, 7, update);
  const submit = () =>
    change(db, 1, { action: "request", site: "peepal", size: 4, family: true });
  submit();
  change(db, 7, { action: "approve", id: 1 });
  assert.equal(
    db.prepare("SELECT free FROM availability WHERE site='peepal'").get()?.free,
    6,
  );
  change(db, 4, { action: "reset" });
  assert.throws(submit, /Verification/);
});
test("approval rechecks stale report and leaves pending request unchanged", (t) => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  change(db, 1, { action: "request", site: "yamuna", size: 4, family: true });
  db.exec("UPDATE reports SET reported=NULL WHERE site='yamuna'");
  assert.throws(
    () => change(db, 2, { action: "approve", id: 1 }),
    /Verification/,
  );
  assert.equal(db.prepare("SELECT status FROM stays").get()?.status, "Pending");
  change(db, 2, { action: "report", site: "yamuna", free: 5 });
  change(db, 2, { action: "approve", id: 1 });
  assert.equal(db.prepare("SELECT status FROM stays").get()?.status, "Held");
});
test("migrate existing stays without losing a hold or refreshing stale timestamps on restart", (t) => {
  const dir = mkdtempSync(tmpdir() + "/wl-");
  const path = dir + "/test.sqlite";
  let db = openDb(path);
  db.exec(
    "ALTER TABLE stays DROP COLUMN pinLat; ALTER TABLE stays DROP COLUMN pinLon; ALTER TABLE stays DROP COLUMN family; INSERT INTO stays(site,size,status) VALUES('yamuna',3,'Held');UPDATE reports SET reported=1 WHERE site='yamuna'",
  );
  db.close();
  db = openDb(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true });
  });
  assert.equal(db.prepare("SELECT family FROM stays").get()?.family, 0);
  assert.equal(
    db.prepare("SELECT free FROM availability WHERE site='yamuna'").get()?.free,
    2,
  );
  assert.equal(
    db.prepare("SELECT reported FROM reports WHERE site='yamuna'").get()
      ?.reported,
    1,
  );
});

test("operator panels check the assigned and comparison shelters against Cedar", async (t) => {
  const db = openDb(":memory:");
  const server = app(db).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    db.close();
  });
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const desk = async (role: number) =>
    (
      await fetch("http://127.0.0.1:" + addr.port + "/api/desk", {
        headers: { "x-demo-role": String(role) },
      })
    ).json();
  for (const [role, site] of [
    [2, "yamuna"],
    [3, "ridge"],
    [7, "peepal"],
  ] as const) {
    assert.deepEqual((await desk(role)).permissions, [
      { site, allowed: true },
      { site: site === "yamuna" ? "ridge" : "yamuna", allowed: false },
    ]);
  }
  assert.deepEqual((await desk(1)).permissions, []);
  assert.deepEqual((await desk(4)).permissions, []);
});

test("desk shows the latest decision time, actor and conflict to the correct roles", async (t) => {
  const db = openDb(":memory:");
  const server = app(db).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
    db.close();
  });
  await once(server, "listening");
  const addr = server.address();
  assert(addr && typeof addr === "object");
  const rows = async (role: number) =>
    (
      await (
        await fetch("http://127.0.0.1:" + addr.port + "/api/desk", {
          headers: { "x-demo-role": String(role) },
        })
      ).json()
    ).rows;
  const request = { action: "request", size: 4, site: "yamuna", family: true };
  const first = change(db, 1, request).id;
  const second = change(db, 1, request).id;
  change(db, 2, { action: "approve", id: first });
  change(db, 2, { action: "approve", id: second });
  const at = db
    .prepare("SELECT at FROM history WHERE stay=? ORDER BY id DESC LIMIT 1")
    .get(second)!.at;
  for (const role of [1, 2, 4]) {
    const result = await rows(role);
    assert.equal(result[0].updatedBy, "Yamuna operator");
    assert.equal(result[0].updated, at);
    assert.equal(result[0].status, "Conflict");
    assert.equal(result[1].status, "Held");
  }
  assert.deepEqual(await rows(3), []);
  change(db, 4, { action: "advance", minutes: 15 });
  const expired = (await rows(2))[1];
  assert.equal(expired.status, "Expired");
  assert.equal(expired.updatedBy, "System");
  assert.equal(expired.updated, expired.expires);
});

import delhi from "./delhi.json" with { type: "json" };

test("offline map fits the NCT boundary and includes roads in outer Delhi", () => {
  const [[south, west], [north, east]] = delhi.bounds;
  assert.ok(south < 28.41 && north > 28.88 && west < 76.84 && east > 77.34);
  assert.match(delhi.outline, /^M.+Z$/);
  // Each absolute M starts a new road segment in the projected SVG.
  const roads = Array.from(
    (delhi.main + delhi.road + delhi.lane).matchAll(/M(\d+) (\d+)/g),
    ([, x, y]) => [Number(x), Number(y)],
  );
  const mercator = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180));
  for (const [area, lat, lon] of [
    ["Narela", 28.8426, 77.0918],
    ["Mundhela Kalan", 28.6118, 76.8953],
    ["Dwarka", 28.6007, 77.0429],
    ["Asola", 28.4531, 77.1848],
    ["Shahdara", 28.6773, 77.2903],
  ] as const) {
    const x = (delhi.width * (lon - west)) / (east - west);
    const y =
      (delhi.height * (mercator(north) - mercator(lat))) /
      (mercator(north) - mercator(south));
    assert.ok(
      roads.some(([a, b]) => Math.hypot(a - x, b - y) < 120),
      "No roads near " + area,
    );
  }
});

import { insideDelhi, pinAt, rowStart } from "./locations.ts";
import { walkingEstimate } from "./matching.ts";
import boundary from "./boundary.json" with { type: "json" };

test("pin validation uses the offline NCT outline including its irregular edges", () => {
  const { bounds, width, height, outline } = delhi;
  assert.deepEqual(boundary, { bounds, width, height, outline });
  for (const p of [...origins, ...catalog]) assert.ok(insideDelhi(p));
  assert.equal(origins.length, 49);
  assert.equal(new Set(origins.map((o) => o.name)).size, origins.length);
  assert.deepEqual(
    origins.slice(0, 3).map((o) => o.name),
    ["Delhi Gate", "Karol Bagh", "India Gate"],
  );
  assert.equal(pinAt({ lat: 28.48, lon: 76.9 }), null);
  assert.deepEqual(pinAt({ lat: 28.60087, lon: 77.04313 }), {
    lat: 28.601,
    lon: 77.043,
  });
});

test("outer neighbourhoods rerank the full network and retain operator boundaries", (t) => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  assert.equal(fixtures.length, 12);
  for (const [name, site] of Object.entries({
    Dwarka: "amaltas",
    Narela: "kesar",
    Rohini: "chinar",
    Najafgarh: "banyan",
    Badarpur: "palash",
    "Dilshad Garden": "champa",
  })) {
    const origin = origins.find((o) => o.name === name)!;
    const top = rank(fixtures, origin, 4, false, now)[0];
    assert.equal(top.site, site);
    assert.ok(top.km < 1);
    const actor = catalog.find((c) => c.site === site)!.operator;
    assert.equal(canConfirm(db, actor, site), true);
    assert.equal(canConfirm(db, 2, site), false);
  }
  assert.notEqual(
    rank(
      fixtures,
      origins.find((o) => o.name === "Badarpur")!,
      4,
      true,
      now,
    )[0].site,
    "palash",
  );
});

test("walking estimates account for detours and round time up", () => {
  assert.deepEqual(walkingEstimate(0), { km: 0, minutes: 0 });
  assert.deepEqual(walkingEstimate(1), { km: 1.3, minutes: 20 });
  assert.equal(walkingEstimate(2).minutes, 39);
});

test("invalid pins and unknown landmark IDs never create stays or receipts", (t) => {
  const db = openDb(":memory:");
  t.after(() => db.close());
  for (const origin of [
    -1,
    origins.length,
    1.5,
    "0",
    null,
    {},
    [],
    { lat: NaN, lon: 77.1 },
    { lat: "28.6", lon: 77.1 },
    { lat: 28.48, lon: 76.9 },
    { lat: 29, lon: 77.2 },
  ]) {
    assert.throws(
      () =>
        change(
          db,
          1,
          { action: "request", site: "yamuna", size: 2, origin },
          "wrong_pin",
        ),
      /Invalid origin/,
    );
  }
  assert.equal(db.prepare("SELECT * FROM stays").get(), undefined);
  assert.equal(db.prepare("SELECT * FROM receipts").get(), undefined);
});

test("a coarse Dwarka pin survives restart, replay and a linked alternative", (t) => {
  const dir = mkdtempSync(tmpdir() + "/wl-pin-");
  const path = dir + "/test.sqlite";
  let db = openDb(path);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true });
  });
  const input = {
    action: "request",
    site: "amaltas",
    size: 4,
    family: true,
    origin: { lat: 28.60087, lon: 77.04313 },
  };
  const { id } = change(db, 1, input, "dwarka_pin");
  change(db, 10, { action: "decline", id });
  db.close();
  db = openDb(path);
  const pin = { lat: 28.601, lon: 77.043 };
  assert.ok(change(db, 1, { ...input, origin: pin }, "dwarka_pin").replayed);
  assert.throws(
    () => change(db, 1, { ...input, origin: 0 }, "dwarka_pin"),
    /different details/,
  );
  assert.ok(
    !String(db.prepare("SELECT payload FROM receipts").get()!.payload).includes(
      "28.60087",
    ),
  );
  assert.throws(
    () => change(db, 1, { action: "reassign", id, site: "yamuna" }),
    /recommendation changed/,
  );
  const next = change(db, 1, { action: "reassign", id, site: "banyan" });
  const rows = db.prepare("SELECT * FROM stays ORDER BY id").all();
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.pinLat, pin.lat);
    assert.equal(row.pinLon, pin.lon);
    assert.equal(
      rowStart({
        origin: Number(row.origin),
        pinLat: Number(row.pinLat),
        pinLon: Number(row.pinLon),
      }).name,
      "Pin near Dwarka",
    );
  }
  assert.equal(rows[1].replaces, id);
  assert.equal(
    change(db, 13, { action: "approve", id: next.id }).event,
    "Held",
  );
});
