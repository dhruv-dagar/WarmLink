import { holdMs, minute } from "./clock.ts";
import { rowStart } from "./locations.ts";
import { RacePanel } from "./RacePanel.tsx";
import { Finder } from "./Finder.tsx";
import {
  alternative,
  needsVerification,
  catalog,
  type Availability,
} from "./matching.ts";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import "./recovery.css";
import { Brand, Skyline } from "./Brand.tsx";
import {
  OperatorBanner,
  CapacityEditor,
  Permissions,
  Network,
  Stamp,
  siteName,
  type Permission,
  type NetworkTotals,
} from "./Desks.tsx";
import "./dilli.css";
import { CommandCentre, CoordinatorNav } from "./CommandCentre.tsx";
import type { TrendPoint } from "./overview.ts";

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
      <main className="diagnostic">
        <div className="kicker">
          DELHI &nbsp; / &nbsp; WINTER SHELTER NETWORK
        </div>
        <div className="mast">
          <h1>Who can confirm a stay?</h1>
          <Skyline />
        </div>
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
  analytics?: NetworkTotals;
  trends?: TrendPoint[];
  sites: Availability[];
  permissions: Permission[];
  now: number;
  offset: number;
  rows: {
    id: number;
    site: string;
    size: number;
    family: number;
    origin: number;
    pinLat: number | null;
    pinLon: number | null;
    status: string;
    expires: number | null;
    extended: number;
    replaces: number | null;
    redirected: number;
    updated: number | null;
    updatedBy: string;
  }[];
  events: {
    id: number;
    stay: number;
    shelter: string | null;
    label: string;
    event: string;
    at: number;
  }[];
};
function Workspace({
  role,
  lab,
  select,
}: {
  role: number;
  lab: boolean;
  select: (lab: boolean) => void;
}) {
  const [data, set] = useState<Desk>();

  const [offline, setOffline] = useState(false);
  const operator = catalog.find((c) => c.operator === role);
  const assigned = data?.sites.find((s) => s.site === operator?.site);
  const due = data?.rows.filter((r) => r.status === "Held").length ?? 0;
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
        const r = await fetch("/api/desk", {
          headers,
          signal: AbortSignal.timeout(5000),
        });
        if (!r.ok) throw Error();
        const d = await r.json();
        if (alive) {
          set(d);
          setOffline(false);
        }
      } catch {
        if (alive) setOffline(true);
      }
      if (alive) timer = window.setTimeout(poll, 1500);
    }
    if (!busy) void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [busy]);
  const disabled = offline || busy || !!uncertain;
  async function send(
    action: string,
    id?: number,
    details: Record<string, unknown> = {},
    token = crypto.randomUUID() as string,
  ) {
    if (posting.current || offline) return;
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
          notify(`Request sent to ${name} for a group of ${details.size}.`);
        }
        if (action === "reassign")
          notify("New request sent. The receiving operator must approve it.");
        if (action === "verifyRequest")
          notify("Verification requested. Waiting for the shelter operator.");
        if (action === "capacity")
          notify("Shelter settings saved. The report time is unchanged.");
        if (action === "extend")
          notify("Hold extended by " + holdMs / minute + " minutes.");
        if (action === "report") notify("Availability verified.");
      } else if (submittedSearch === search.current) {
        if (d.receipt?.event === "Conflict") return; // The request row already explains the conflict.
        const prefix = operator
          ? siteName(operator.site) + " operator"
          : roles[role - 1];
        warn(
          prefix +
            " · " +
            (d.error || "Check the current status and try again."),
        );
      }
    } catch {
      retry({ action, id, details, token });
      warn("Could not confirm the result. Retry the same operation safely.");
    } finally {
      posting.current = false;
      lock(false);
    }
  }
  // Only operators prioritize the next arrival. Preserve the other desks' history order.
  const queue = operator
    ? data?.rows.slice().sort((a, b) => {
        const order = (status: string) =>
          (
            ({ Held: 0, Pending: 1, "Checked in": 2 }) as Record<string, number>
          )[status] ?? 3;
        return (
          order(a.status) - order(b.status) ||
          (a.status === "Held" ? Number(a.expires) - Number(b.expires) : 0) ||
          b.id - a.id
        );
      })
    : data?.rows;
  const activity = data && (
    <section id="activity" tabIndex={-1}>
      <div className="top">
        <strong>{operator ? "Shelter activity" : "Recent activity"}</strong>
      </div>
      {!data.events.length && (
        <footer>New requests and operator decisions will appear here.</footer>
      )}
      <div className="events">
        {data.events.map((e) => (
          <div className="row" key={e.id}>
            <span>
              {e.shelter ? siteName(e.shelter) : "Desk"}
              {e.stay ? " #" + e.stay : ""} · {e.label} · {e.event}
            </span>
            <small>
              <Stamp ms={e.at} />
            </small>
          </div>
        ))}
      </div>
      {role === 4 && (
        <footer>
          <button
            disabled={disabled}
            onClick={() =>
              confirm(
                "Clear all simulated requests and history, reset the clock and restore the original reports and reopen all shelters at full capacity?",
              ) && send("reset")
            }
          >
            Reset demo
          </button>
        </footer>
      )}
    </section>
  );
  const feedback = (
    <>
      {notice && (
        <div className="message" role="status">
          {notice}
          {role === 1 && <a href="#requests">View requests ↓</a>}
        </div>
      )}
      {error && (
        <div className="message problem" role="alert">
          {error}
        </div>
      )}
    </>
  );
  return (
    <main
      className={
        role === 1 ? "volunteer" : operator ? "operator" : "coordinator"
      }
    >
      <div className="mast">
        <div>
          <div className="kicker">
            Delhi &nbsp; / &nbsp; Winter shelter network
          </div>
          <h1>
            {role === 1
              ? "Find a shelter"
              : role === 4
                ? lab
                  ? "Simulation Lab"
                  : "Command centre"
                : siteName(operator!.site) + " shelter"}
          </h1>
        </div>
        <Skyline />
      </div>
      {data?.analytics && <CoordinatorNav lab={lab} select={select} />}
      {offline && (
        <div role="alert" className="offline">
          Connection lost. Displayed counts may be outdated. Reconnecting…
        </div>
      )}
      {data?.analytics && (
        <div id="simulator" tabIndex={-1} hidden={!lab}>
          <RacePanel />
        </div>
      )}
      {data?.analytics && !lab && (
        <section className="timeControls">
          <div>
            <strong>Demo clock · +{data.offset} min</strong>
            <small>Advances holds and reports for all desks.</small>
          </div>
          <div className="controls">
            {[1, 5, 15, 60].map((minutes) => (
              <button
                className={minutes === 15 ? "" : "secondary"}
                key={minutes}
                disabled={disabled}
                onClick={() => send("advance", undefined, { minutes })}
              >
                +{minutes} min
              </button>
            ))}
          </div>
        </section>
      )}
      {data && role !== 4 && data.offset > 0 && (
        <div className="offset">Demo clock · +{data.offset} min</div>
      )}

      {role !== 1 && feedback}
      {uncertain && (
        <section className="row">
          Unconfirmed {uncertain.action}
          <button
            disabled={offline}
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
        <div id="overview" hidden={lab}>
          {role === 1 ? (
            <Finder
              feedback={feedback}
              onSelectionChange={clearFeedback}
              verify={(site) => send("verifyRequest", undefined, { site })}
              sites={data.sites}
              now={data.now}
              busy={disabled}
              request={(site, size, family, origin) =>
                send("request", undefined, { site, size, family, origin })
              }
            />
          ) : assigned ? (
            <OperatorBanner
              site={assigned}
              now={data.now}
              held={assigned.held ?? 0}
              checked={assigned.checked ?? 0}
              disabled={disabled}
              verify={() =>
                send("report", undefined, {
                  site: assigned.site,
                  free: assigned.free,
                })
              }
            />
          ) : null}
          {data.analytics && (
            <CommandCentre
              sites={data.sites}
              rows={data.rows}
              now={data.now}
              points={data.trends ?? []}
            />
          )}
          <div className="deskGrid">
            {data.analytics && (
              <div id="reports" tabIndex={-1}>
                <Network
                  sites={data.sites}
                  now={data.now}
                  analytics={data.analytics}
                />
              </div>
            )}
            <section id="requests" tabIndex={-1}>
              <div className="top">
                <strong>Stay requests</strong>
                {operator && (
                  <span>
                    {due} {due === 1 ? "group" : "groups"} due
                  </span>
                )}
                <span>
                  {offline ? (
                    "Disconnected"
                  ) : (
                    <>
                      As of <Stamp ms={data.now} />
                    </>
                  )}
                </span>
              </div>
              {!data.rows.length && <footer>No requests yet.</footer>}
              {queue?.map((r) => (
                <div
                  className="row request"
                  role="group"
                  aria-label={"Request " + r.id + " at " + siteName(r.site)}
                  id={"request-" + r.id}
                  tabIndex={-1}
                  key={r.id}
                >
                  <div>
                    <b>
                      #{r.id} · {siteName(r.site)} · Group of {r.size}
                    </b>
                    {r.family ? " · Family" : ""}
                    {r.updated != null && (
                      <small className="source">
                        {rowStart(r).name} · {r.updatedBy} ·{" "}
                        <Stamp ms={r.updated} />
                      </small>
                    )}
                    {r.replaces !== null && (
                      <small className="source">
                        Follow-up to #{r.replaces}
                      </small>
                    )}
                    {r.status === "Held" && r.expires !== null && (
                      <>
                        <small className="source">
                          Arrive by <Stamp ms={r.expires} />
                          {!!r.extended && " · Extended once"}
                        </small>
                        <Countdown
                          expires={r.expires}
                          now={data.now}
                          offline={offline}
                        />
                      </>
                    )}
                  </div>
                  <em data-status={r.status}>{r.status}</em>
                  {["Conflict", "Expired", "Declined"].includes(r.status) && (
                    <Recovery
                      row={r}
                      data={data}
                      disabled={disabled}
                      request={
                        role === 1
                          ? (site) => send("reassign", r.id, { site })
                          : undefined
                      }
                    />
                  )}
                  {operator &&
                    assigned &&
                    (r.status === "Pending" ||
                      (r.status === "Held" && !r.extended)) &&
                    (!!assigned.closed ||
                      needsVerification(assigned.reported, data.now)) && (
                      <small className="needReport">
                        {assigned.closed
                          ? "Reopen the shelter"
                          : "Verify your free places above"}{" "}
                        {r.status === "Held"
                          ? "before extending this hold."
                          : "before approving."}
                      </small>
                    )}
                  {(operator || role === 1) && (
                    <div className="actions">
                      {operator && r.status === "Pending" && (
                        <>
                          <button
                            disabled={
                              disabled ||
                              !assigned ||
                              !!assigned.closed ||
                              needsVerification(assigned.reported, data.now)
                            }
                            onClick={() => send("approve", r.id)}
                          >
                            Approve
                          </button>
                          <button
                            disabled={disabled}
                            className="secondary"
                            onClick={() => send("decline", r.id)}
                          >
                            Decline
                          </button>
                        </>
                      )}
                      {operator && r.status === "Held" && (
                        <button
                          disabled={disabled}
                          onClick={() => send("arrive", r.id)}
                        >
                          Check in
                        </button>
                      )}
                      {operator &&
                        assigned &&
                        r.status === "Held" &&
                        !r.extended &&
                        !assigned.closed &&
                        !needsVerification(assigned.reported, data.now) && (
                          <button
                            className="secondary"
                            disabled={disabled}
                            onClick={() => send("extend", r.id)}
                          >
                            Extend {holdMs / minute} min
                          </button>
                        )}
                      {operator && r.status === "Checked in" && (
                        <button
                          disabled={disabled}
                          onClick={() => send("checkout", r.id)}
                        >
                          Check out
                        </button>
                      )}
                      {["Held", "Pending"].includes(r.status) && (
                        <button
                          className="secondary"
                          disabled={disabled}
                          onClick={() => {
                            if (
                              confirm(
                                "Cancel request #" +
                                  r.id +
                                  " and release any held places?",
                              )
                            )
                              send("cancel", r.id);
                          }}
                        >
                          Cancel request
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </section>
            {assigned && (
              <aside className="settingsColumn">
                <CapacityEditor
                  key={assigned.revision}
                  site={assigned}
                  disabled={disabled}
                  save={(capacity, closed) =>
                    send("capacity", undefined, {
                      site: assigned.site,
                      capacity,
                      closed,
                      revision: assigned.revision,
                    })
                  }
                />
                <Permissions checks={data.permissions} />
              </aside>
            )}
            {operator && activity}
          </div>
          {data.analytics && activity}
        </div>
      )}
    </main>
  );
}
function Countdown({
  expires,
  now,
  offline,
}: {
  expires: number;
  now: number;
  offline: boolean;
}) {
  const [seconds, show] = useState(
    Math.max(0, Math.ceil((expires - now) / 1000)),
  );
  useEffect(() => {
    const start = performance.now();
    function update() {
      show(
        Math.max(
          0,
          Math.ceil((expires - now - (performance.now() - start)) / 1000),
        ),
      );
    }
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [now, expires]);
  return (
    <small className="timer" role="timer">
      {offline
        ? "Awaiting server time"
        : seconds === 0
          ? "Checking expiry…"
          : "Hold ends in " +
            Math.floor(seconds / 60) +
            ":" +
            String(seconds % 60).padStart(2, "0")}
    </small>
  );
}
function Recovery({
  row,
  data,
  disabled,
  request,
}: {
  row: Desk["rows"][number];
  data: Desk;
  disabled: boolean;
  request?: (site: string) => void;
}) {
  const follow = data.rows.find((r) => r.replaces === row.id);
  if (follow)
    return (
      <div className="nextOption">
        Continued as #{follow.id} · {follow.site} · {follow.status}
      </div>
    );
  if (row.redirected)
    return (
      <div className="nextOption">
        A follow-up request was sent to another shelter.
      </div>
    );
  const next = alternative(data.sites, row, data.now);
  const label = next ? next.site[0].toUpperCase() + next.site.slice(1) : "";
  return (
    <div className="nextOption">
      {row.status === "Conflict" ? "Insufficient capacity at approval. " : ""}
      {next
        ? "From " +
          rowStart(row).name +
          ", try " +
          label +
          " (" +
          next.km.toFixed(2) +
          " km, " +
          next.free +
          " free). A new request and operator approval are required."
        : "No other verified shelter currently fits this group."}
      {next && request && (
        <button disabled={disabled} onClick={() => request(next.site)}>
          Request {label} for {row.size}
        </button>
      )}
    </div>
  );
}
function App() {
  const [role, set] = useState(
    roles[Number(sessionStorage.role) - 1] ? Number(sessionStorage.role) : 1,
  );
  const [lab, select] = useState(false);
  useEffect(() => {
    document.title = "WarmLink · " + (lab ? "Simulation Lab" : roles[role - 1]);
  }, [role, lab]);
  return (
    <>
      <nav>
        <Brand />
        {role !== 5 && (
          <a className="skip" href={lab ? "#simulator" : "#requests"}>
            {lab ? "Skip to simulator" : "Skip to stay requests"}
          </a>
        )}

        <label>
          Demo role{" "}
          <select
            value={role}
            onChange={(e) => {
              sessionStorage.role = e.target.value;
              select(false);
              set(Number(e.target.value));
              window.scrollTo(0, 0);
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
        <Workspace key={role} role={role} lab={lab} select={select} />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
