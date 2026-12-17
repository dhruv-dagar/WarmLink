import { runRace } from "./race.ts";
const run = await runRace(100);
try {
  const { rounds, passed, overbooked, holds, conflicts, medianMs, p95Ms } =
    run.result;
  const retry = run.replay();
  console.log(
    JSON.stringify(
      { rounds, passed, overbooked, holds, conflicts, medianMs, p95Ms, retry },
      null,
      2,
    ),
  );
  if (passed !== rounds || !retry.unchanged) process.exitCode = 1;
} finally {
  run.dispose();
}
