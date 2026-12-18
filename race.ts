import { Worker } from "node:worker_threads";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { alternative } from "./matching.ts";
import { change, inventory, openDb, type Receipt } from "./storage.ts";
import type { Availability } from "./matching.ts";

type Attempt = { id: number; token: string };
type Scenario = "compete" | "fit" | "duplicate";
function compete(workers: Worker[], attempts: Attempt[]) {
  const gate = new Int32Array(new SharedArrayBuffer(4));
  let ready = 0,
    start = 0;
  const results = workers.map(
    (worker, i) =>
      new Promise<Receipt>((resolve, reject) => {
        const timeout = setTimeout(
          () => finish(undefined, Error("Allocation timed out")),
          15000,
        );
        function finish(result?: Receipt, error?: Error) {
          clearTimeout(timeout);
          worker.off("message", message);
          worker.off("error", fail);
          worker.off("exit", exit);
          if (error) reject(error);
          else resolve(result!);
        }
        function fail(error: Error) {
          finish(undefined, error);
        }
        function exit() {
          fail(Error("Worker stopped"));
        }
        function message(value: Receipt | "ready") {
          if (value !== "ready") {
            finish(value);
            return;
          }
          if (++ready === workers.length) {
            start = performance.now();
            Atomics.store(gate, 0, 1);
            Atomics.notify(gate, 0);
          }
        }
        worker.on("message", message);
        worker.once("error", fail);
        worker.once("exit", exit);
        worker.postMessage({ ...attempts[i], gate });
      }),
  );
  return Promise.all(results).then((receipts) => ({
    receipts,
    ms: performance.now() - start,
  }));
}

export async function runRace(rounds: 1 | 100, scenario: Scenario = "compete") {
  const dir = mkdtempSync(join(tmpdir(), "warmlink-race-"));
  const path = join(dir, "isolated.sqlite");
  const db = openDb(path);
  const workers: Worker[] = [];
  function dispose() {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
  function free() {
    return Number(
      db.prepare("SELECT free FROM availability WHERE site='yamuna'").get()!
        .free,
    );
  }
  function log() {
    return db.prepare("SELECT stay,event FROM history ORDER BY id").all() as {
      stay: number;
      event: string;
    }[];
  }
  const times: number[] = [];
  let passed = 0,
    overbooked = 0,
    holds = 0,
    conflicts = 0,
    replays = 0;
  let last!: { receipts: Receipt[]; attempts: Attempt[]; ms: number };
  try {
    try {
      for (let i = 0; i < 2; i++)
        workers.push(
          new Worker(new URL("./race-worker.ts", import.meta.url), {
            workerData: { path },
          }),
        );
      for (let i = 0; i < rounds; i++) {
        change(db, 4, { action: "reset" });
        const request = (size: number) =>
          Number(
            change(db, 1, {
              action: "request",
              site: "yamuna",
              size,
              family: true,
              origin: 0,
            }).id,
          );
        const first = {
          id: request(scenario === "fit" ? 2 : 4),
          token: randomUUID(),
        };
        const second =
          scenario === "duplicate"
            ? first
            : { id: request(scenario === "fit" ? 3 : 4), token: randomUUID() };
        const attempts = [first, second];
        const { receipts, ms } = await compete(workers, attempts);
        times.push(ms);
        const held = receipts.filter(
          (r) => r.event === "Held" && !r.replayed,
        ).length;
        const lost = receipts.filter((r) => r.event === "Conflict").length;
        const repeated = receipts.filter((r) => r.replayed).length;
        holds += held;
        conflicts += lost;
        replays += repeated;
        const remaining = free();
        if (remaining < 0) overbooked++;
        const events = log();
        if (
          held === (scenario === "fit" ? 2 : 1) &&
          lost === Number(scenario === "compete") &&
          repeated === Number(scenario === "duplicate") &&
          remaining === (scenario === "fit" ? 0 : 1) &&
          events.filter((e) => e.event === "Held").length === held &&
          events.filter((e) => e.event === "Conflict").length === lost
        )
          passed++;
        last = { receipts, ms, attempts };
      }
    } finally {
      await Promise.all(workers.map((w) => w.terminate()));
    }
    const { attempts, receipts, ms } = last;
    const winner =
      attempts[receipts.findIndex((r) => r.event === "Held" && !r.replayed)];
    const events = log();
    const remaining = free();
    const sites = db.prepare(inventory).all() as Availability[];
    const fallback = alternative(
      sites,
      { site: "yamuna", origin: 0, size: 4, family: 1 },
      Date.now(),
    );
    times.sort((a, b) => a - b);
    const result = {
      runId: randomUUID(),
      rounds,
      passed,
      overbooked,
      holds,
      conflicts,
      replays,
      ms,
      remaining,
      events,
      receipts,
      fallback,
      medianMs:
        (times[Math.floor((rounds - 1) / 2)] + times[Math.floor(rounds / 2)]) /
        2,
      p95Ms: times[Math.ceil(rounds * 0.95) - 1],
    };
    function replay() {
      if (!winner) throw Error("No successful approval");
      const receipt = change(
        db,
        2,
        { action: "approve", id: winner.id },
        winner.token,
      );
      return {
        receipt,
        remaining: free(),
        unchanged:
          receipt.replayed &&
          free() === remaining &&
          JSON.stringify(events) === JSON.stringify(log()),
      };
    }
    return { result, replay, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
export type RaceResult = Awaited<ReturnType<typeof runRace>>["result"];
export type ReplayResult = ReturnType<
  Awaited<ReturnType<typeof runRace>>["replay"]
>;

// One isolated run per local demo server. Discard after 10 minutes or on replacement.
export function raceEndpoint(authorize: (id: number) => boolean) {
  let current: Awaited<ReturnType<typeof runRace>> | undefined;
  let running = false,
    expiry: NodeJS.Timeout | undefined;
  function clear() {
    clearTimeout(expiry);
    current?.dispose();
    current = undefined;
  }
  return async function race(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Content-Type", "application/json");
    function fail(code: number, error: string) {
      res.statusCode = code;
      res.end(JSON.stringify({ error }));
    }
    if (req.method !== "POST") return fail(405, "Use POST");
    if (!authorize(Number(req.headers["x-demo-role"])))
      return fail(403, "Select Coordinator.");
    if (running) return fail(409, "Another race is running.");
    const mode = req.headers["x-race-mode"];
    if (mode === "replay") {
      if (!current || current.result.runId !== req.headers["x-run-id"])
        return fail(409, "Run expired or replaced. Start a new race.");
      try {
        res.end(JSON.stringify(current.replay()));
      } catch {
        fail(500, "Replay failed.");
      }
      return;
    }
    if (mode !== "single" && mode !== "stress")
      return fail(400, "Choose one or 100 rounds.");
    running = true;
    try {
      clear();
      current = await runRace(mode === "stress" ? 100 : 1);
      expiry = setTimeout(clear, 600000).unref();
      res.end(JSON.stringify(current.result));
    } catch (error) {
      console.error(error);
      fail(500, "Race failed. Try again.");
    } finally {
      running = false;
    }
  };
}
