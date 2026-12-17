import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { isAuthorized } from "@cedar-policy/cedar-wasm/nodejs";

const rules = readFileSync(new URL("./confirm.cedar", import.meta.url), "utf8");

export function openDb(path: string) {
  const db = new DatabaseSync(path);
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

export function app(db: DatabaseSync) {
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/api/desk") return desk(db, req, res);
    if (req.method !== "GET") {
      res.writeHead(405).end();
      return;
    }
    const url = req.url ?? "";
    try {
      if (url === "/api/health") {
        const checks = [1, 2, 3, 4].map((id) => ({
          label: db.prepare("SELECT label FROM actors WHERE id=?").get(id)!
            .label,
          decision: canConfirm(db, id, "yamuna") ? "Allow" : "Deny",
          expected: id === 2 ? "Allow" : "Deny",
        }));
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify({ checks }));
        return;
      }
      const file = url === "/" ? "/index.html" : url;
      if (
        (file === "/index.html" ||
          /^\/assets\/[a-zA-Z0-9_-]+\.(js|css)$/.test(file)) &&
        existsSync("dist" + file)
      ) {
        const type = file.endsWith(".js")
          ? "text/javascript"
          : file.endsWith(".css")
            ? "text/css"
            : "text/html";
        res
          .writeHead(200, { "Content-Type": type + "; charset=utf-8" })
          .end(readFileSync("dist" + file));
      } else res.writeHead(404).end();
    } catch (error) {
      console.error(error);
      res.writeHead(503).end();
    }
  });
}

import type { IncomingMessage, ServerResponse } from "node:http";
function init(db: DatabaseSync) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS shelters(site TEXT PRIMARY KEY,total INTEGER NOT NULL) STRICT;
 INSERT OR IGNORE INTO shelters VALUES ('yamuna',5),('ridge',8);
 CREATE TABLE IF NOT EXISTS stays(id INTEGER PRIMARY KEY AUTOINCREMENT,site TEXT REFERENCES shelters(site),size INTEGER NOT NULL CHECK(size>0),status TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,stay INTEGER,actor INTEGER,event TEXT,at INTEGER) STRICT;
 CREATE VIEW IF NOT EXISTS availability AS SELECT s.*,total-coalesce((SELECT sum(size) FROM stays WHERE site=s.site AND status IN ('Held','Checked in')),0) AS free FROM shelters s;
 `);
}
class Fault extends Error {
  code: number;
  constructor(code: number, msg: string) {
    super(msg);
    this.code = code;
  }
}
export function change(db: DatabaseSync, actor: number, input: any) {
  const { action, site, size, id } = input ?? {};
  db.exec("BEGIN IMMEDIATE");
  try {
    let key = id,
      event;
    if (action === "request") {
      if (actor !== 1)
        throw new Fault(403, "Only volunteers may request places.");
      if (typeof site !== "string" || !Number.isSafeInteger(size) || size < 1)
        throw new Fault(400, "Enter a positive whole group size.");
      const s = db.prepare("SELECT * FROM availability WHERE site=?").get(site);
      if (!s || size > Number(s.free))
        throw new Fault(409, "Choose a shelter with enough places.");
      event = "Pending";
      key = db
        .prepare("INSERT INTO stays(site,size,status) VALUES(?,?,?)")
        .run(site, size, event).lastInsertRowid;
    } else if (action === "reset" && actor === 4) {
      db.exec("DELETE FROM history; DELETE FROM stays;");
      db.exec("COMMIT");
      return;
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
        const s = db
          .prepare("SELECT free FROM availability WHERE site=?")
          .get(row.site)!;
        if (Number(row.size) > Number(s.free))
          throw new Fault(409, "Insufficient capacity. Decline this request.");
        event = "Held";
      } else throw new Fault(409, "Invalid status change.");
      db.prepare("UPDATE stays SET status=? WHERE id=?").run(event, id);
    }
    db.prepare("INSERT INTO history(stay,actor,event,at) VALUES(?,?,?,?)").run(
      key,
      actor,
      event,
      Date.now(),
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
async function desk(
  db: DatabaseSync,
  req: IncomingMessage,
  res: ServerResponse,
) {
  res.setHeader("Content-Type", "application/json");
  try {
    const actor = Number(req.headers["x-demo-role"]);
    const user = db.prepare("SELECT * FROM actors WHERE id=?").get(actor);
    if (!user) throw new Fault(403, "Select a demo role.");
    if (req.method === "POST") {
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 2048) throw new Fault(413, "Too large");
      }
      change(db, actor, JSON.parse(body));
    } else if (req.method !== "GET") throw new Fault(405, "Invalid method");
    const filter = user.role === "operator" ? String(user.site) : "";
    res.end(
      JSON.stringify({
        sites: db.prepare("SELECT * FROM availability").all(),
        rows: db
          .prepare("SELECT * FROM stays WHERE ?='' OR site=? ORDER BY id DESC")
          .all(filter, filter),
        events:
          actor === 4
            ? db
                .prepare(
                  "SELECT history.*,label FROM history JOIN actors ON actors.id=actor ORDER BY history.id DESC LIMIT 30",
                )
                .all()
            : [],
      }),
    );
  } catch (e) {
    res.statusCode =
      e instanceof Fault ? e.code : e instanceof SyntaxError ? 400 : 500;
    res.end(
      JSON.stringify({
        error: e instanceof Fault ? e.message : "Request failed",
      }),
    );
  }
}
