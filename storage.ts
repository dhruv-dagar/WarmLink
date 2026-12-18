import { pinAt } from "./locations.ts";
import { clock, expire, sweep, minute, holdMs } from "./clock.ts";
import {
  catalog,
  origins,
  exclusions,
  alternative,
  needsVerification,
  type Availability,
} from "./matching.ts";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { isAuthorized } from "@cedar-policy/cedar-wasm/nodejs";

const rules = readFileSync(new URL("./confirm.cedar", import.meta.url), "utf8");

export function openDb(path: string) {
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec(`
    CREATE TABLE IF NOT EXISTS actors (
      id INTEGER PRIMARY KEY, label TEXT NOT NULL, role TEXT NOT NULL, site TEXT NOT NULL
    ) STRICT;
    INSERT OR IGNORE INTO actors VALUES
      (1,'Volunteer','volunteer',''),
      (2,'Yamuna operator','operator','yamuna'),
      (3,'Ridge operator','operator','ridge'),
      (4,'Coordinator','coordinator','');
  `);
  init(db);
  sweep(db);
  return db;
}

export function canConfirm(db: DatabaseSync, id: number, site: string) {
  const actor = db.prepare("SELECT role,site FROM actors WHERE id=?").get(id);
  if (!actor) return false;
  const principal = { type: "User", id: String(id) };
  const resource = { type: "Shelter", id: site };
  const result = isAuthorized({
    principal,
    resource,
    action: { type: "Action", id: "confirm" },
    context: {},
    policies: { staticPolicies: rules },
    entities: [
      {
        uid: principal,
        attrs: { role: String(actor.role), site: String(actor.site) },
        parents: [],
      },
      { uid: resource, attrs: { site }, parents: [] },
    ],
  });
  if (result.type === "failure" || result.response.diagnostics.errors.length)
    throw Error("Cedar evaluation failed");
  return result.response.decision === "allow";
}

function init(db: DatabaseSync) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS demo_clock(id INTEGER PRIMARY KEY CHECK(id=1),minutes INTEGER NOT NULL) STRICT;
 INSERT OR IGNORE INTO demo_clock VALUES(1,0);
 CREATE TABLE IF NOT EXISTS verification(site TEXT PRIMARY KEY REFERENCES shelters(site),asked INTEGER NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS receipts(
   actor INTEGER NOT NULL, token TEXT NOT NULL, payload TEXT NOT NULL,
   stay INTEGER, event TEXT NOT NULL, PRIMARY KEY(actor,token)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS shelters(site TEXT PRIMARY KEY,total INTEGER NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS reports(site TEXT PRIMARY KEY REFERENCES shelters(site),reported INTEGER) STRICT;
 CREATE TABLE IF NOT EXISTS stays(id INTEGER PRIMARY KEY AUTOINCREMENT,site TEXT REFERENCES shelters(site),size INTEGER NOT NULL CHECK(size>0),status TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,stay INTEGER,actor INTEGER,event TEXT,at INTEGER) STRICT;
 CREATE INDEX IF NOT EXISTS history_by_stay ON history(stay,id);
 CREATE VIEW IF NOT EXISTS availability AS SELECT s.*,total-coalesce((SELECT sum(size) FROM stays WHERE site=s.site AND status IN ('Held','Checked in')),0) AS free FROM shelters s;
 `);
  if (
    !db
      .prepare("SELECT 1 FROM pragma_table_info('stays') WHERE name='family'")
      .get()
  )
    db.exec("ALTER TABLE stays ADD COLUMN family INTEGER NOT NULL DEFAULT 0");
  if (
    !db
      .prepare("SELECT 1 FROM pragma_table_info('stays') WHERE name='origin'")
      .get()
  )
    db.exec("ALTER TABLE stays ADD COLUMN origin INTEGER NOT NULL DEFAULT 0");
  for (const column of ["pinLat", "pinLon"]) {
    if (
      !db
        .prepare("SELECT 1 FROM pragma_table_info('stays') WHERE name=?")
        .get(column)
    )
      db.exec("ALTER TABLE stays ADD COLUMN " + column + " REAL");
  }
  if (
    !db
      .prepare("SELECT 1 FROM pragma_table_info('stays') WHERE name='expires'")
      .get()
  ) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec("ALTER TABLE stays ADD COLUMN expires INTEGER");
      // Give pre-upgrade holds a single grace period. Never extend on restart.
      db.prepare("UPDATE stays SET expires=? WHERE status='Held'").run(
        clock(db).now + holdMs,
      );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  if (
    !db
      .prepare("SELECT 1 FROM pragma_table_info('stays') WHERE name='replaces'")
      .get()
  )
    db.exec(
      "ALTER TABLE stays ADD COLUMN replaces INTEGER REFERENCES stays(id)",
    );
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS one_replacement ON stays(replaces) WHERE replaces IS NOT NULL; CREATE INDEX IF NOT EXISTS due_holds ON stays(expires) WHERE status='Held'",
  );
  for (const c of catalog) {
    db.prepare("INSERT OR IGNORE INTO shelters(site,total) VALUES(?,?)").run(
      c.site,
      c.total,
    );
    db.prepare("INSERT OR IGNORE INTO actors VALUES(?,?,'operator',?)").run(
      c.operator,
      c.site[0].toUpperCase() + c.site.slice(1) + " operator",
      c.site,
    );
  }
  seedReports(db);
}
function seedReports(db: DatabaseSync) {
  const now = clock(db).now;
  for (const c of catalog)
    db.prepare("INSERT OR IGNORE INTO reports VALUES(?,?)").run(
      c.site,
      c.age === null ? null : now - c.age * 60000,
    );
}
export const inventory =
  "SELECT a.*,r.reported,v.asked FROM availability a LEFT JOIN reports r USING(site) LEFT JOIN verification v USING(site)";
function requireMatch(
  db: DatabaseSync,
  site: string,
  size: number,
  family: boolean,
  now: number,
) {
  const snapshot = db.prepare(inventory + " WHERE a.site=?").get(site);
  if (!snapshot) throw new Fault(400, "Unknown shelter.");
  const reasons = exclusions(snapshot as Availability, size, family, now);
  if (reasons.length)
    throw new Fault(
      409,
      reasons.join(" · ") +
        ". Check the latest report or choose another shelter.",
    );
}
export class Fault extends Error {
  code: number;
  constructor(code: number, msg: string) {
    super(msg);
    this.code = code;
  }
}
export type Receipt = { id: number | null; event: string; replayed: boolean };
export function change(
  db: DatabaseSync,
  actor: number,
  input: any,
  token?: string,
): Receipt {
  const {
    action,
    site,
    size,
    id,
    family = false,
    origin: rawOrigin = 0,
    free,
  } = input ?? {};
  if (token !== undefined && !/^[a-zA-Z0-9_-]{8,128}$/.test(token))
    throw new Fault(400, "Invalid Idempotency-Key.");
  // Normalize before recording an idempotency receipt. Never keep raw pin precision.
  const origin = typeof rawOrigin === "number" ? rawOrigin : pinAt(rawOrigin);
  if (
    origin === null ||
    (typeof origin === "number" &&
      (!Number.isSafeInteger(origin) || !origins[origin]))
  )
    throw new Fault(400, "Invalid origin. Choose a point inside Delhi.");
  const payload = JSON.stringify([
    action,
    site,
    action === "advance" ? input.minutes : size,
    id,
    family,
    origin,
    free,
  ]);
  db.exec("BEGIN IMMEDIATE");
  try {
    const { now } = clock(db);
    expire(db, now);
    // A rejected late check-in must not roll back an already due expiry.
    db.exec("SAVEPOINT command");
    if (token) {
      const saved = db
        .prepare("SELECT * FROM receipts WHERE actor=? AND token=?")
        .get(actor, token);
      if (saved) {
        if (saved.payload !== payload)
          throw new Fault(409, "Key already used with different details.");
        db.exec("COMMIT");
        return {
          id: saved.stay as number | null,
          event: String(saved.event),
          replayed: true,
        };
      }
    }
    const result = mutate(db, actor, { ...input, origin }, now);
    if (token)
      db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)").run(
        actor,
        token,
        payload,
        result.id,
        result.event,
      );
    db.exec("COMMIT");
    return { ...result, replayed: false };
  } catch (error) {
    if (error instanceof Fault) {
      db.exec("ROLLBACK TO command; COMMIT");
    } else db.exec("ROLLBACK");
    throw error;
  }
}

// Called only under the write lock. Capacity is derived from stays, never decremented separately.
function mutate(
  db: DatabaseSync,
  actor: number,
  input: any,
  now: number,
): Omit<Receipt, "replayed"> {
  const { action, site, size, id, family = false, origin = 0 } = input ?? {};
  let key: number | null = id,
    event: string;
  if (action === "request") {
    if (actor !== 1)
      throw new Fault(403, "Only volunteers may request places.");
    if (typeof site !== "string" || !Number.isSafeInteger(size) || size < 1)
      throw new Fault(400, "Enter a positive whole group size.");
    if (typeof family !== "boolean")
      throw new Fault(400, "Invalid family preference.");
    const named = typeof origin === "number";
    requireMatch(db, site, size, family, now);
    event = "Pending";
    key = Number(
      db
        .prepare(
          "INSERT INTO stays(site,size,status,family,origin,pinLat,pinLon) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          site,
          size,
          event,
          Number(family),
          named ? origin : -1,
          named ? null : origin.lat,
          named ? null : origin.lon,
        ).lastInsertRowid,
    );
  } else if (action === "advance") {
    if (actor !== 4)
      throw new Fault(403, "Only the coordinator can advance the simulation.");
    const minutes = input.minutes;
    if (![1, 5, 15, 60].includes(minutes))
      throw new Fault(400, "Invalid clock increment.");
    db.prepare("UPDATE demo_clock SET minutes=minutes+? WHERE id=1").run(
      minutes,
    );
    now += minutes * minute;
    expire(db, now);
    key = null;
    event = "Advanced demo by " + minutes + " min";
  } else if (action === "verifyRequest") {
    if (actor !== 1)
      throw new Fault(403, "Only volunteers can request verification.");
    const s =
      typeof site === "string" &&
      db.prepare(inventory + " WHERE a.site=?").get(site);
    if (!s) throw new Fault(400, "Unknown shelter.");
    if (!needsVerification(s.reported as number | null, now))
      throw new Fault(409, "This report is still current.");
    if (
      !db
        .prepare("INSERT OR IGNORE INTO verification VALUES(?,?)")
        .run(site, now).changes
    )
      throw new Fault(409, "Verification already requested.");
    key = null;
    event = "Requested verification at " + site;
  } else if (action === "reassign") {
    if (actor !== 1)
      throw new Fault(403, "Only volunteers can request an alternative.");
    const previous =
      Number.isSafeInteger(id) &&
      db.prepare("SELECT * FROM stays WHERE id=?").get(id);
    if (
      !previous ||
      !["Expired", "Conflict", "Declined"].includes(String(previous.status))
    )
      throw new Fault(
        409,
        "Only expired, declined or conflicting requests can be redirected.",
      );
    if (db.prepare("SELECT 1 FROM stays WHERE replaces=?").get(id))
      throw new Fault(409, "Another request already follows this one.");
    const next = alternative(
      db.prepare(inventory).all() as Availability[],
      {
        site: String(previous.site),
        size: Number(previous.size),
        family: Number(previous.family),
        origin: Number(previous.origin),
        pinLat: previous.pinLat as number | null,
        pinLon: previous.pinLon as number | null,
      },
      now,
    );
    if (!next || next.site !== site)
      throw new Fault(
        409,
        "The recommendation changed. Review the updated option.",
      );
    event = "Pending";
    key = Number(
      db
        .prepare(
          "INSERT INTO stays(site,size,status,family,origin,pinLat,pinLon,replaces) VALUES(?,?,?,?,?,?,?,?)",
        )
        .run(
          site,
          previous.size,
          event,
          previous.family,
          previous.origin,
          previous.pinLat,
          previous.pinLon,
          id,
        ).lastInsertRowid,
    );
  } else if (action === "report") {
    if (typeof site !== "string" || !canConfirm(db, actor, site))
      throw new Fault(403, "Only the assigned operator can verify capacity.");
    const current = db
      .prepare("SELECT free FROM availability WHERE site=?")
      .get(site);
    if (!current || current.free !== input.free)
      throw new Fault(
        409,
        "Availability changed. Review the current count before confirming.",
      );
    db.prepare("INSERT OR REPLACE INTO reports VALUES(?,?)").run(site, now);
    db.prepare("DELETE FROM verification WHERE site=?").run(site);
    event = "Confirmed " + input.free + " free";
    key = null;
  } else if (action === "reset" && actor === 4) {
    db.exec(
      "DELETE FROM history; DELETE FROM stays; DELETE FROM reports; DELETE FROM verification; UPDATE demo_clock SET minutes=0;",
    );
    seedReports(db);
    return { id: null, event: "Reset" };
  } else {
    const row =
      Number.isSafeInteger(id) &&
      db.prepare("SELECT * FROM stays WHERE id=?").get(id);
    if (!row) throw new Fault(404, "Request not found.");
    if (
      !(actor === 1 && action === "cancel") &&
      !canConfirm(db, actor, String(row.site))
    )
      throw new Fault(
        403,
        "Only the assigned operator can update this request.",
      );
    if (action === "cancel" && ["Held", "Pending"].includes(String(row.status)))
      event = "Cancelled";
    else if (action === "checkout" && row.status === "Checked in")
      event = "Checked out";
    else if (row.status === "Expired")
      throw new Fault(409, "Hold expired. Request a new stay.");
    else if (action === "arrive" && row.status === "Held") event = "Checked in";
    else if (action === "decline" && row.status === "Pending")
      event = "Declined";
    else if (action === "approve" && row.status === "Pending") {
      const current = db
        .prepare("SELECT free FROM availability WHERE site=?")
        .get(row.site)!;
      if (Number(row.size) > Number(current.free)) {
        event = "Conflict";
      } else {
        requireMatch(
          db,
          String(row.site),
          Number(row.size),
          Boolean(row.family),
          now,
        );
        event = "Held";
      }
    } else throw new Fault(409, "Invalid status change.");
    db.prepare("UPDATE stays SET status=?, expires=? WHERE id=?").run(
      event,
      event === "Held" ? now + holdMs : null,
      id,
    );
  }
  db.prepare("INSERT INTO history(stay,actor,event,at) VALUES(?,?,?,?)").run(
    key,
    actor,
    action === "reassign" ? "Pending via #" + id : event,
    now,
  );
  return { id: key, event };
}
