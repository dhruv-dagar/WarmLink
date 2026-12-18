import { sweep } from "./clock.ts";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync } from "node:fs";
import {
  Fault,
  inventory,
  canConfirm,
  change,
  type Receipt,
} from "./storage.ts";
export { openDb, canConfirm, change } from "./storage.ts";
import { raceEndpoint } from "./race.ts";
export function app(db: DatabaseSync) {
  const race = raceEndpoint();
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/api/race") return race(req, res);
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
          /^\/assets\/[a-zA-Z0-9_-]+\.(js|css|woff2)$/.test(file)) &&
        existsSync("dist" + file)
      ) {
        const type = file.endsWith(".woff2")
          ? "font/woff2"
          : file.endsWith(".js")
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
  server.once("listening", () => {
    const interval = setInterval(() => {
      try {
        sweep(db);
      } catch (error) {
        console.error("Hold expiry failed", error);
      }
    }, 1000);
    interval.unref();
    server.once("close", () => clearInterval(interval));
  });
  return server;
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
    let receipt: Receipt | undefined;
    if (req.method === "POST") {
      let body = "";
      for await (const part of req) {
        body += part;
        if (body.length > 2048) throw new Fault(413, "Too large");
      }
      const token = req.headers["idempotency-key"];
      if (typeof token !== "string")
        throw new Fault(400, "Idempotency-Key required.");
      receipt = change(db, actor, JSON.parse(body), token);
      if (receipt.event === "Conflict") res.statusCode = 409;
    } else if (req.method !== "GET") throw new Fault(405, "Invalid method");
    const time = sweep(db);
    const filter = user.role === "operator" ? String(user.site) : "";
    res.end(
      JSON.stringify({
        receipt,
        error:
          receipt?.event === "Conflict"
            ? "Insufficient capacity. Check the alternative for this group."
            : undefined,
        // These checks explain the demo role. Writes still enforce Cedar under the lock.
        permissions: filter
          ? [filter, filter === "yamuna" ? "ridge" : "yamuna"].map((site) => ({
              site,
              allowed: canConfirm(db, actor, site),
            }))
          : [],
        sites: db.prepare(inventory).all(),
        ...time,
        rows: db
          .prepare(
            `SELECT s.*, EXISTS(SELECT 1 FROM stays next WHERE next.replaces=s.id) AS redirected,
                 h.at AS updated, coalesce(a.label, 'System') AS updatedBy
             FROM stays s
             LEFT JOIN history h ON h.id=(SELECT max(id) FROM history WHERE stay=s.id)
             LEFT JOIN actors a ON a.id=h.actor
             WHERE ?='' OR s.site=? ORDER BY s.id DESC`,
          )
          .all(filter, filter),
        events:
          actor === 4
            ? db
                .prepare(
                  "SELECT history.*,COALESCE(label,'System') AS label FROM history LEFT JOIN actors ON actors.id=actor ORDER BY history.id DESC LIMIT 30",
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
