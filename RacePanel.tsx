import React, { useState } from "react";
import type { RaceResult, ReplayResult } from "./race.ts";
import "./race.css";

export function RacePanel() {
  const [result, setResult] = useState<RaceResult>();
  const [retry, setRetry] = useState<ReplayResult>();
  const [running, setRunning] = useState("");
  const [error, setError] = useState("");
  async function run(mode: "single" | "stress" | "replay") {
    setRunning(mode);
    setError("");
    setRetry(undefined);
    if (mode !== "replay") setResult(undefined);
    try {
      const res = await fetch("/api/race", {
        method: "POST",
        headers: {
          "x-demo-role": "4",
          "x-race-mode": mode,
          "x-run-id": result?.runId ?? "",
        },
      });
      const body = await res.json();
      if (!res.ok) throw Error(body.error);
      if (mode === "replay") setRetry(body);
      else setResult(body);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "The run failed. Please retry.",
      );
    } finally {
      setRunning("");
    }
  }
  const busy = !!running;
  const groups = ["A", "B"];
  const winner = result?.receipts.findIndex((r) => r.event === "Held");
  const pass =
    result && result.rounds === result.passed && result.overbooked === 0;
  return (
    <section className="race" aria-label="Allocation simulator">
      <div className="top">
        <strong>Allocation simulator</strong>
        <span>Isolated demo · Yamuna</span>
      </div>
      <div className="raceBody">
        <h2>Two families, five places</h2>
        <p>
          Two Yamuna operator sessions each try to approve a family of four. The
          test runs in a separate database and leaves your queue untouched.
        </p>
        <div className="controls">
          <button disabled={busy} onClick={() => run("single")}>
            Run race
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => run("stress")}
          >
            Test 100 rounds
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <div aria-live="polite">
          {running && (
            <div className="raceNote">
              {running === "stress"
                ? "Testing 100 pairs of approvals…"
                : running === "replay"
                  ? "Retrying the original approval…"
                  : "Starting two database workers…"}
            </div>
          )}
          {result && (
            <>
              <div className={pass ? "raceNote" : "raceNote failed"}>
                <strong>
                  {result.passed} / {result.rounds}{" "}
                  {result.rounds === 1 ? "round" : "rounds"} passed
                </strong>
                <span>{result.overbooked} overbooked</span>
              </div>
              <div className="metrics">
                <div>
                  <strong>{result.holds}</strong>Holds
                </div>
                <div>
                  <strong>{result.conflicts}</strong>Conflicts
                </div>
                <div>
                  <strong>{result.medianMs.toFixed(2)} ms</strong>Median
                </div>
                <div>
                  <strong>{result.p95Ms.toFixed(2)} ms</strong>95th percentile
                </div>
              </div>
              <small>
                Each time measures both approvals from worker release to both
                replies. Setup is excluded.
              </small>
              <div className="sub">
                Round {result.rounds} · {result.ms.toFixed(2)} ms
              </div>
              <div className="slots">
                {Array.from({ length: 5 }, (_, i) => (
                  <span
                    key={i}
                    className={i < 5 - result.remaining ? "used" : ""}
                  >
                    {i < 5 - result.remaining ? "Held" : "Free"}
                  </span>
                ))}
              </div>
              <div className="racers">
                {result.receipts.map((r, i) => (
                  <div key={r.id}>
                    <strong>Family {groups[i]} · 4</strong>
                    <em className={r.event === "Held" ? "Allow" : ""}>
                      {r.event}
                    </em>
                    <small>
                      {r.event === "Held"
                        ? "Four places held at Yamuna."
                        : result.fallback
                          ? "Try " +
                            result.fallback.site[0].toUpperCase() +
                            result.fallback.site.slice(1) +
                            " · " +
                            result.fallback.free +
                            " free. New approval required."
                          : "No verified alternative available."}
                    </small>
                  </div>
                ))}
              </div>
              <details>
                <summary>Decision history</summary>
                <ol>
                  {result.events.map((e, i) => (
                    <li key={i}>
                      Family{" "}
                      {
                        groups[
                          result.receipts.findIndex((r) => r.id === e.stay)
                        ]
                      }{" "}
                      · Request #{e.stay} · {e.event}
                    </li>
                  ))}
                </ol>
                <small>
                  Both families start at Delhi Gate. Cedar checks the Yamuna
                  operator role. SQLite processes one write at a time, so the
                  second approval sees the first hold.
                </small>
              </details>
              <button disabled={busy || !pass} onClick={() => run("replay")}>
                Replay winning approval
              </button>
              {retry && (
                <div
                  className={retry.unchanged ? "raceNote" : "raceNote failed"}
                >
                  {retry.unchanged
                    ? "Family " +
                      groups[winner!] +
                      " · Original receipt reused. No new hold or history entry."
                    : "Unexpected change on retry."}{" "}
                  <strong>{retry.remaining} free</strong>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
