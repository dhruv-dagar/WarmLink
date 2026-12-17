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
  return createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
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
