import { catalog, origins, exclusions, type Availability } from "./matching.ts";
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
 CREATE TABLE IF NOT EXISTS receipts(
   actor INTEGER NOT NULL, token TEXT NOT NULL, payload TEXT NOT NULL,
   stay INTEGER, event TEXT NOT NULL, PRIMARY KEY(actor,token)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS shelters(site TEXT PRIMARY KEY,total INTEGER NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS reports(site TEXT PRIMARY KEY REFERENCES shelters(site),reported INTEGER) STRICT;
 CREATE TABLE IF NOT EXISTS stays(id INTEGER PRIMARY KEY AUTOINCREMENT,site TEXT REFERENCES shelters(site),size INTEGER NOT NULL CHECK(size>0),status TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,stay INTEGER,actor INTEGER,event TEXT,at INTEGER) STRICT;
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
  const now = Date.now();
  for (const c of catalog)
    db.prepare("INSERT OR IGNORE INTO reports VALUES(?,?)").run(
      c.site,
      c.age === null ? null : now - c.age * 60000,
    );
}
export const inventory =
  "SELECT a.*,r.reported FROM availability a LEFT JOIN reports r USING(site)";
function requireMatch(
  db: DatabaseSync,
  site: string,
  size: number,
  family: boolean,
) {
  const snapshot = db.prepare(inventory + " WHERE a.site=?").get(site);
  if (!snapshot) throw new Fault(400, "Unknown shelter.");
  const reasons = exclusions(
    snapshot as Availability,
    size,
    family,
    Date.now(),
  );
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
    origin = 0,
    free,
  } = input ?? {};
  if (token !== undefined && !/^[a-zA-Z0-9_-]{8,128}$/.test(token))
    throw new Fault(400, "Invalid Idempotency-Key.");
  const payload = JSON.stringify([
    action,
    site,
    size,
    id,
    family,
    origin,
    free,
  ]);
  db.exec("BEGIN IMMEDIATE");
  try {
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
    const result = mutate(db, actor, input);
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
    db.exec("ROLLBACK");
    throw error;
  }
}

// Called only under the write lock. Capacity is derived from stays, never decremented separately.
function mutate(
  db: DatabaseSync,
  actor: number,
  input: any,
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
    if (!Number.isSafeInteger(origin) || !origins[origin])
      throw new Fault(400, "Invalid origin.");
    requireMatch(db, site, size, family);
    event = "Pending";
    key = Number(
      db
        .prepare(
          "INSERT INTO stays(site,size,status,family,origin) VALUES(?,?,?,?,?)",
        )
        .run(site, size, event, Number(family), origin).lastInsertRowid,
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
    db.prepare("INSERT OR REPLACE INTO reports VALUES(?,?)").run(
      site,
      Date.now(),
    );
    event = "Confirmed " + input.free + " free";
    key = null;
  } else if (action === "reset" && actor === 4) {
    db.exec("DELETE FROM history; DELETE FROM stays; DELETE FROM reports;");
    seedReports(db);
    return { id: null, event: "Reset" };
  } else {
    const row =
      Number.isSafeInteger(id) &&
      db.prepare("SELECT * FROM stays WHERE id=?").get(id);
    if (!row) throw new Fault(404, "Request not found.");
    if (!canConfirm(db, actor, String(row.site)))
      throw new Fault(
        403,
        "Only the assigned operator can update this request.",
      );
    if (action === "arrive" && row.status === "Held") event = "Checked in";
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
        );
        event = "Held";
      }
    } else throw new Fault(409, "Invalid status change.");
    db.prepare("UPDATE stays SET status=? WHERE id=?").run(event, id);
  }
  db.prepare("INSERT INTO history(stay,actor,event,at) VALUES(?,?,?,?)").run(
    key,
    actor,
    event,
    Date.now(),
  );
  return { id: key, event };
}
