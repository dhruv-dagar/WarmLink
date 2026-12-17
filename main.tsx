import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type Report = {
  checks: { label: string; decision: string; expected: string }[];
};
function App() {
  const [data, setData] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function run() {
    setBusy(true);
    setError(false);
    setData(undefined);
    try {
      const res = await fetch("/api/health", {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw Error();
      setData(await res.json());
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void run();
  }, []);
  const pass = data?.checks.every((row) => row.expected === row.decision);
  return (
    <>
      <header>
        <b>
          <svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true">
            <rect width="36" height="36" rx="10" fill="#ffb455" />
            <path
              d="M6 17L18 7L30 17M10 17V28H26V17M18 28V21"
              fill="none"
              stroke="#142e42"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
          WarmLink
        </b>
        <small>Simulation • No real beds reserved</small>
      </header>
      <main>
        <div className="kicker">
          DELHI &nbsp; / &nbsp; WINTER SHELTER NETWORK
        </div>
        <h1>Who can confirm a stay?</h1>
        <p>
          Check which team members can approve a request at the fictional Yamuna
          shelter. Each role is evaluated locally by Cedar.
        </p>
        <section aria-live="polite">
          <div className="top">
            <strong>Access check</strong>
            <span>
              {busy
                ? "Checking…"
                : error
                  ? "Service offline"
                  : pass
                    ? "✓ All checks passed"
                    : "Review required"}
            </span>
          </div>
          {error && <p role="alert">Check the local server and try again.</p>}
          {data?.checks.map((row) => (
            <div className="row" key={row.label}>
              <div>{row.label}</div>
              <em className={row.decision}>{row.decision}</em>
            </div>
          ))}
          <footer>
            <small>
              {data
                ? "SQLite connected · Cedar evaluated locally"
                : "Local simulation"}
            </small>
            <button disabled={busy} onClick={run}>
              Run again ↻
            </button>
          </footer>
        </section>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
