import { parentPort, workerData } from "node:worker_threads";
import { change, openDb, Fault } from "./storage.ts";
const port = parentPort!;
const db = openDb(workerData.path);
port.on("message", ({ gate, id, token, actor = 2, operation }) => {
  // The parent releases both contenders only once both connections are ready.
  port.postMessage("ready");
  if (Atomics.wait(gate, 0, 0, 10000) === "timed-out")
    throw Error("Rendezvous timed out");
  try {
    port.postMessage(
      change(db, actor, operation ?? { action: "approve", id }, token),
    );
  } catch (error) {
    if (!operation || !(error instanceof Fault)) throw error;
    port.postMessage({ error: error.code });
  }
});
