import { firstBucket, intervals, type TrendPoint } from "./overview.ts";
import { sweep, minute } from "./clock.ts";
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
  permitted,
  change,
  type Receipt,
} from "./storage.ts";
export { openDb, canConfirm, change } from "./storage.ts";
import { raceEndpoint } from "./race.ts";
// Honour explicit refusals and fall back to the original file for older clients.
export function acceptsGzip(header = "") {
  return header.split(",").some((value) => {
    const [coding, quality] = value
      .toLowerCase()
      .split(";")
      .map((s) => s.trim());
    if (coding !== "gzip") return false;
    if (quality === undefined) return true;
    const q = Number(quality.replace(/^q\s*=\s*/, ""));
    return q > 0 && q <= 1;
  });
}

export function app(db: DatabaseSync) {
  const race = raceEndpoint((id) => permitted(db, id, "runSimulation"));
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
        let path = "dist" + file;
        // Only Vite fingerprinted assets are immutable. HTML and API results
        // keep the default no-store policy across builds and demo role changes.
        if (file.startsWith("/assets/")) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          if (!file.endsWith(".woff2")) {
            res.setHeader("Vary", "Accept-Encoding");
            if (
              acceptsGzip(req.headers["accept-encoding"]) &&
              existsSync(path + ".gz")
            ) {
              path += ".gz";
              res.setHeader("Content-Encoding", "gzip");
            }
          }
        }
        const bytes = readFileSync(path);
        res
          .writeHead(200, {
            "Content-Type": type,
            "Content-Length": bytes.length,
          })
          .end(bytes);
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

// Keep a bounded series independent of the 30-entry activity feed.
// Only the original submission counts as demand. Each new hold is an allocation.
export function demandHistory(db: DatabaseSync, now: number) {
  const width = intervals[0] * minute;
  const maxWidth = Math.max(...intervals) * minute;
  const from = firstBucket(now, maxWidth);
  return db
    .prepare(
      `
  SELECT CAST(h.at / ? AS INTEGER) * ? AS start,
    sum(CASE WHEN h.event='Pending' THEN s.size ELSE 0 END) AS requested,
    sum(CASE WHEN h.event='Held' THEN s.size ELSE 0 END) AS allocated
  FROM history h JOIN stays s ON h.stay=s.id
  WHERE h.at BETWEEN ? AND ? AND h.event IN ('Pending','Held')
  GROUP BY 1 ORDER BY 1
 `,
    )
    .all(width, width, from, now) as TrendPoint[];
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
    const network = permitted(db, actor, "viewAnalytics");
    const local = filter && permitted(db, actor, "shelterActivity", filter);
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
        trends: network ? demandHistory(db, time.now) : undefined,
        analytics: network
          ? db
              .prepare(
                "SELECT sum(held) AS held, sum(checked) AS checked, sum(unavailable) AS maintenance, sum(closed) AS closed FROM availability",
              )
              .get()
          : undefined,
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
          network || local
            ? db
                .prepare(
                  `
         SELECT h.*,coalesce(a.label,'System') AS label,coalesce(h.site,s.site) AS shelter
         FROM history h LEFT JOIN actors a ON a.id=h.actor LEFT JOIN stays s ON s.id=h.stay
         WHERE ?=1 OR coalesce(h.site,s.site)=?
         ORDER BY h.id DESC LIMIT 30
        `,
                )
                .all(Number(network), filter)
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
