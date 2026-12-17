import { parentPort, workerData } from "node:worker_threads";
import { change, openDb } from "./storage.ts";
const port = parentPort!;
const db = openDb(workerData.path);
port.on("message", ({ gate, id, token }) => {
  // The parent releases both contenders only once both connections are ready.
  port.postMessage("ready");
  if (Atomics.wait(gate, 0, 0, 10000) === "timed-out")
    throw Error("Rendezvous timed out");
  port.postMessage(change(db, 2, { action: "approve", id }, token));
});
