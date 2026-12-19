import { useState } from "react";
import {
  BedDouble,
  Users,
  Inbox,
  Timer,
  ClockAlert,
  UserRoundSearch,
  ArrowDownRight,
  BellRing,
  Grid2X2,
  ChartNoAxesCombined,
  FlaskConical,
  LayoutDashboard,
} from "lucide-react";
import { siteName, Stamp } from "./Desks.tsx";
import { type Availability, catalog } from "./matching.ts";
import {
  type QueueItem,
  type TrendPoint,
  overview,
  series,
  heat,
  expiringMinutes,
  intervals,
} from "./overview.ts";
import "./command.css";

export function CoordinatorNav({
  lab,
  select,
}: {
  lab: boolean;
  select: (lab: boolean) => void;
}) {
  return (
    <div className="commandNav" role="group" aria-label="Coordinator views">
      <button
        aria-pressed={!lab}
        aria-controls="overview"
        onClick={() => select(false)}
      >
        <LayoutDashboard size={17} />
        Overview
      </button>
      <button
        aria-pressed={lab}
        aria-controls="simulator"
        onClick={() => select(true)}
      >
        <FlaskConical size={17} />
        Simulation Lab
      </button>
      {!lab && (
        <div>
          <a href="#reports">Shelter reports ↓</a>
          <a href="#requests">Stay requests ↓</a>
          <a href="#activity">Activity ↓</a>
        </div>
      )}
    </div>
  );
}

function Trends({ now, points }: { now: number; points: TrendPoint[] }) {
  const [period, choose] = useState<(typeof intervals)[number]>(10);
  const values = series(points, now, period);
  const requested = values.reduce((sum, p) => sum + p.requested, 0);
  const allocated = values.reduce((sum, p) => sum + p.allocated, 0);
  const max = Math.max(1, ...values.flatMap((p) => [p.requested, p.allocated]));
  return (
    <section className="trends" aria-label="Demand and allocations">
      <div className="trendInfo">
        <h2>
          <ChartNoAxesCombined />
          Demand & allocations
        </h2>
        <div className="chartKeys">
          <span>
            <i />
            {requested} requested
          </span>
          <span>
            <i />
            {allocated} allocated
          </span>
        </div>
        <p>
          Places in first requests and new holds. Follow-ups can create another
          hold. The last interval is in progress.
        </p>
        <div className="intervals" role="group" aria-label="Chart interval">
          {intervals.map((m) => (
            <button
              key={m}
              aria-pressed={m === period}
              onClick={() => choose(m)}
            >
              {m === 60 ? "Hourly" : "10 min"}
            </button>
          ))}
        </div>
      </div>
      <div
        className="trendPlot"
        role="list"
        aria-label="Places per interval in IST"
      >
        {values.map((v) => (
          <div key={v.start} role="listitem">
            <div className="bars">
              {(["requested", "allocated"] as const).map((key) => (
                <div
                  className={key}
                  key={key}
                  style={{ height: (v[key] * 100) / max + "%" }}
                  title={v[key] + " places " + key}
                >
                  <b>
                    {v[key]}
                    <span className="chartText"> places {key}</span>
                  </b>
                </div>
              ))}
            </div>
            <Stamp ms={v.start} />
          </div>
        ))}
        {!requested && !allocated && (
          <span className="noHistory">No requests or holds in this window</span>
        )}
      </div>
    </section>
  );
}

export function CommandCentre({
  sites,
  rows,
  now,
  points,
}: {
  sites: Availability[];
  rows: QueueItem[];
  now: number;
  points: TrendPoint[];
}) {
  const summary = overview(sites, rows, now);
  const metrics = [
    {
      label: "Verified free",
      value: summary.free,
      hint: summary.verified + " shelters verified",
      Icon: BedDouble,
    },
    {
      label: "Occupancy",
      value: summary.occupancy === null ? "—" : summary.occupancy + "%",
      hint:
        summary.checked +
        "/" +
        summary.operating +
        " checked in · " +
        summary.held +
        " held",
      Icon: Users,
    },
    {
      label: "Pending",
      value: summary.pending,
      hint: "Awaiting approval",
      Icon: Inbox,
    },
    {
      label: "Expiring holds",
      value: summary.expiring,
      hint: "Next " + expiringMinutes + " minutes",
      Icon: Timer,
    },
    {
      label: "Unverified",
      value: summary.unverified,
      hint: "Stale or missing",
      Icon: ClockAlert,
    },
    {
      label: "Unfulfilled",
      value: summary.unfulfilled,
      hint: "No follow-up yet",
      Icon: UserRoundSearch,
    },
  ];
  return (
    <div className="command">
      <section className="readings" aria-label="Network snapshot">
        {metrics.map(({ label, value, hint, Icon }) => (
          <div key={label}>
            <span>
              <Icon size={16} />
              {label}
            </span>
            <strong>{value}</strong>
            <small>{hint}</small>
          </div>
        ))}
      </section>
      <div className="commandPanels">
        <section className="heatmap">
          <div className="commandHeading">
            <h2>
              <Grid2X2 />
              Capacity heatmap
            </h2>
            <small>
              Free places · <Stamp ms={now} />
            </small>
          </div>
          <div className="heatGrid">
            {sites
              .slice()
              .sort(
                (a, b) =>
                  catalog.findIndex((c) => c.site === a.site) -
                  catalog.findIndex((c) => c.site === b.site),
              )
              .map((s) => {
                const state = heat(s, now);
                const count =
                  state === "closed"
                    ? "Closed"
                    : state === "unverified"
                      ? "Verify"
                      : s.free + " free";
                return (
                  <a
                    key={s.site}
                    data-heat={state}
                    href={"#report-" + s.site}
                    title={"View " + siteName(s.site) + " report"}
                  >
                    <strong>{siteName(s.site)}</strong>
                    <span>{count}</span>
                  </a>
                );
              })}
          </div>
          <div className="heatKey">
            <span data-heat="open">Half or more</span>
            <span data-heat="limited">Under half</span>
            <span data-heat="full">Full</span>
            <span data-heat="unverified">Unverified</span>
            <span data-heat="closed">Closed</span>
          </div>
        </section>
        <section className="priority">
          <div className="commandHeading">
            <h2>
              <BellRing />
              Priority alerts
            </h2>
            <strong>{summary.alerts.length}</strong>
          </div>
          <div className="alertList">
            {summary.alerts.length === 0 && (
              <p>No urgent arrivals, unresolved requests or report issues.</p>
            )}
            {summary.alerts.map((item) => (
              <a key={item.target} href={"#" + item.target}>
                <span data-level={item.level}>{item.level}</span>
                <div>
                  <b>{item.title}</b>
                  <small>{item.detail}</small>
                </div>
                <ArrowDownRight size={17} />
              </a>
            ))}
          </div>
        </section>
      </div>
      <Trends now={now} points={points} />
    </div>
  );
}
