import { RacePanel } from "./RacePanel.tsx";
import { alternative, origins } from "./matching.ts";
import { Finder } from "./Finder.tsx";
import { ageLabel, catalog, type Availability } from "./matching.ts";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type Report = {
  checks: { label: string; decision: string; expected: string }[];
};
function Access() {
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
const roles = [
  "Volunteer",
  "Yamuna operator",
  "Ridge operator",
  "Coordinator",
  "Cedar check",
  ...catalog
    .slice(2)
    .map((c) => c.site[0].toUpperCase() + c.site.slice(1) + " operator"),
];
type Desk = {
  sites: Availability[];
  now: number;
  rows: {
    id: number;
    site: string;
    size: number;
    family: number;
    origin: number;
    status: string;
  }[];
  events: {
    id: number;
    stay: number;
    label: string;
    event: string;
    at: number;
  }[];
};
function Workspace({ role }: { role: number }) {
  const [data, set] = useState<Desk>();
  const operator = catalog.find((c) => c.operator === role);
  const [notice, notify] = useState("");
  const [error, warn] = useState("");
  const [busy, lock] = useState(false);
  const posting = useRef(false);
  const [uncertain, retry] = useState<{
    action: string;
    id: number | undefined;
    details: Record<string, unknown>;
    token: string;
  }>();
  // A response for an earlier search must not label the current result.
  const search = useRef(0);
  function clearFeedback() {
    search.current++;
    notify("");
    warn("");
  }
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(""), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const headers = { "x-demo-role": String(role) };
  useEffect(() => {
    let alive = true;
    let timer: number;
    async function poll() {
      try {
        const r = await fetch("/api/desk", { headers });
        if (!r.ok) throw Error();
        const d = await r.json();
        if (alive) set(d);
      } catch {
        if (alive) set(undefined);
      }
      if (alive) timer = window.setTimeout(poll, 1500);
    }
    if (!busy) void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [busy]);
  async function send(
    action: string,
    id?: number,
    details: Record<string, unknown> = {},
    token = crypto.randomUUID() as string,
  ) {
    if (posting.current) return;
    posting.current = true;
    retry(undefined);
    const submittedSearch = search.current;
    notify("");
    lock(true);
    warn("");
    try {
      const r = await fetch("/api/desk", {
        headers: { ...headers, "Idempotency-Key": token },
        signal: AbortSignal.timeout(10000),
        method: "POST",
        body: JSON.stringify({ action, id, ...details }),
      });
      const d = await r.json();
      if (r.status >= 500) throw Error();
      if (d.receipt) set(d);
      if (r.ok) {
        if (d.receipt?.replayed) {
          notify("Original result reused. No new changes.");
          return;
        }
        if (action === "request" && submittedSearch === search.current) {
          const site = String(details.site);
          const name = site[0].toUpperCase() + site.slice(1);
          notify(
            `Request sent to ${name} for a group of ${details.size}. See Stay requests for updates.`,
          );
        }
        if (action === "report") notify("Availability verified.");
      } else if (submittedSearch === search.current) warn(d.error);
    } catch {
      retry({ action, id, details, token });
      warn("Could not confirm the result. Retry the same operation safely.");
    } finally {
      posting.current = false;
      lock(false);
    }
  }
  return (
    <main className={role === 1 ? "volunteer" : ""}>
      <div className="kicker">DELHI / WINTER SHELTER NETWORK</div>
      <h1>
        {role === 1
          ? "Find a stay"
          : role === 4
            ? "Network overview"
            : roles[role - 1]}
      </h1>
      {role === 4 && <RacePanel />}
      {uncertain && (
        <section className="row">
          Unconfirmed {uncertain.action}
          <button
            onClick={() =>
              send(
                uncertain.action,
                uncertain.id,
                uncertain.details,
                uncertain.token,
              )
            }
          >
            Retry safely
          </button>
        </section>
      )}
      {!data ? (
        <p>Connecting to the local server…</p>
      ) : (
        <>
          {role === 1 ? (
            <Finder
              onSelectionChange={clearFeedback}
              sites={data.sites}
              now={data.now}
              busy={busy || !!uncertain}
              request={(site, size, family, origin) =>
                send("request", undefined, { site, size, family, origin })
              }
            />
          ) : (
            <div className="cards">
              {data.sites.map((s) => (
                <section key={s.site}>
                  <strong>{s.site} shelter</strong>
                  <h2>
                    {s.free} <small>of {s.total} places free</small>
                  </h2>
                  <progress value={s.free} max={s.total} />
                  <div style={{ textTransform: "none" }}>
                    <small>{ageLabel(s.reported, data.now)}</small>
                  </div>
                  {operator?.site === s.site && (
                    <button
                      disabled={busy || !!uncertain}
                      style={{ marginTop: 10 }}
                      onClick={() =>
                        send("report", undefined, {
                          site: s.site,
                          free: s.free,
                        })
                      }
                    >
                      Verify {s.free} free
                    </button>
                  )}
                </section>
              ))}
            </div>
          )}
          {notice && <p role="status">{notice}</p>}
          {error && <p role="alert">{error}</p>}
          <section>
            <div className="top">
              <strong>Stay requests</strong>
              <span>Updates automatically</span>
            </div>
            {!data.rows.length && <footer>No requests yet.</footer>}
            {data.rows.map((r) => (
              <div className="row" key={r.id}>
                <div>
                  #{r.id} · {r.site} · Group of {r.size}
                  {r.family ? " · Family" : ""}
                </div>
                <em className={r.status === "Held" ? "Allow" : ""}>
                  {r.status}
                </em>
                {r.status === "Conflict" && (
                  <ConflictNotice row={r} data={data} />
                )}
                {operator && (
                  <div className="actions">
                    {r.status === "Pending" ? (
                      <>
                        <button
                          disabled={busy || !!uncertain}
                          onClick={() => send("approve", r.id)}
                        >
                          Approve
                        </button>{" "}
                        <button
                          className="secondary"
                          disabled={busy || !!uncertain}
                          onClick={() => send("decline", r.id)}
                        >
                          Decline
                        </button>
                      </>
                    ) : r.status === "Held" ? (
                      <button
                        disabled={busy || !!uncertain}
                        onClick={() => send("arrive", r.id)}
                      >
                        Check in
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            ))}
          </section>
          {role === 4 && (
            <section>
              <div className="top">Recent activity</div>
              {data.events.map((e) => (
                <div className="row" key={e.id}>
                  {e.stay ? "#" + e.stay : "Report"} · {e.label} · {e.event}
                  <small>{new Date(e.at).toLocaleTimeString()}</small>
                </div>
              ))}
              <footer>
                <button
                  disabled={busy || !!uncertain}
                  onClick={() =>
                    confirm(
                      "Clear all simulated requests and history and restore the original reports?",
                    ) && send("reset")
                  }
                >
                  Reset demo
                </button>
              </footer>
            </section>
          )}
        </>
      )}
    </main>
  );
}
function ConflictNotice({
  row,
  data,
}: {
  row: Desk["rows"][number];
  data: Desk;
}) {
  const next = alternative(data.sites, row, data.now);
  return (
    <div className="nextOption">
      Insufficient capacity at approval.{" "}
      {next
        ? "From " +
          origins[row.origin].name +
          ", try " +
          next.site[0].toUpperCase() +
          next.site.slice(1) +
          " (" +
          next.km.toFixed(2) +
          " km, " +
          next.free +
          " free). A new request and operator approval are required."
        : "No other verified shelter currently fits this group."}
    </div>
  );
}
function App() {
  const [role, set] = useState(Number(sessionStorage.role) || 1);
  return (
    <>
      <nav>
        <label>
          Demo role{" "}
          <select
            value={role}
            onChange={(e) => {
              sessionStorage.role = e.target.value;
              set(Number(e.target.value));
            }}
          >
            {roles.map((r, i) => (
              <option key={r} value={i + 1}>
                {r}
              </option>
            ))}
          </select>
        </label>
      </nav>
      {role === 5 ? (
        <Access />
      ) : (
        <>
          <header>
            <b>WarmLink</b>
            <small>Simulation • No real beds reserved</small>
          </header>
          <Workspace key={role} role={role} />
        </>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
