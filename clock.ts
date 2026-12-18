import type { DatabaseSync } from "node:sqlite";
export const minute = 60_000;
export const holdMs = 15 * minute;

export function clock(db: DatabaseSync) {
  const offset = Number(
    db.prepare("SELECT minutes FROM demo_clock WHERE id=1").get()!.minutes,
  );
  return { offset, now: Date.now() + offset * minute };
}

// Caller owns the write transaction. Transition and activity record are atomic.
export function expire(db: DatabaseSync, now: number) {
  const due = db
    .prepare(
      "UPDATE stays SET status='Expired' WHERE status='Held' AND expires<=? RETURNING id,expires",
    )
    .all(now);
  if (due.length) {
    const record = db.prepare(
      "INSERT INTO history(stay,actor,event,at) VALUES(?,0,'Expired',?)",
    );
    for (const row of due) record.run(row.id, row.expires);
  }
}

// On restart or a desk read, enforce expiry even if the process slept past a deadline.
export function sweep(db: DatabaseSync) {
  const time = clock(db);
  if (
    !db
      .prepare("SELECT 1 FROM stays WHERE status='Held' AND expires<=? LIMIT 1")
      .get(time.now)
  )
    return time;
  db.exec("BEGIN IMMEDIATE");
  try {
    const current = clock(db);
    expire(db, current.now);
    db.exec("COMMIT");
    return current;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
