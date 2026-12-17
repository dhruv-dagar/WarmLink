import React, { useState } from "react";
import {
  ageLabel,
  warning,
  origins,
  rank,
  freshnessMinutes,
  type Availability,
  type Point,
} from "./matching.ts";
import "./finder.css";

type Match = ReturnType<typeof rank>[number];
const x = (p: Point) => Math.round(48 + (p.lon - 77.17) * 4920);
const y = (p: Point) => Math.round(48 + (28.67 - p.lat) * 5570);

function Diagram({
  matches,
  origin,
  focus,
  pick,
}: {
  matches: Match[];
  origin: Point;
  focus: Match;
  pick: (site: string) => void;
}) {
  return (
    <div className="diagram">
      <svg viewBox="0 0 560 460" aria-hidden="true">
        <defs>
          <pattern
            id="blocks"
            width="92"
            height="78"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-20)"
          >
            <rect width="92" height="78" fill="#fbfaf5" />
            <path
              fill="#e5e7de"
              d="M2 2H58V34H2Z M62 2H90V34H62Z M2 38H35V76H2Z M39 38H90V76H39Z"
            />
          </pattern>
        </defs>
        <rect width="560" height="460" fill="url(#blocks)" />
        <path
          fill="#c3dec5"
          d="M0 10L71 0 49 117 109 148 65 234 0 261Z M176 280L230 260 254 310 217 327Z M329 405L371 388 411 460H347Z"
        />
        <path
          fill="none"
          stroke="#afd8e6"
          strokeWidth="31"
          d="M514 -10 Q400 106 477 194 T434 475"
        />
        <g fill="none" stroke="white" strokeWidth="9">
          <path d="M-5 164L158 100 351 102 570 23 M54 -5L148 179 219 229 344 255 419 384 575 399 M-5 356L219 229 266 124 206 -5 M-10 218L149 179 291 306 488 205 566 213 M136 470L182 349 291 306 320 460 M401 -5L339 124 344 255 565 276" />
          <ellipse cx="219" cy="229" rx="41" ry="31" />
        </g>
        <g fontSize="12" letterSpacing="2" fill="#687c7d" fontWeight="700">
          <text x="190" y="206">
            CENTRAL DELHI
          </text>
          <text x="195" y="42">
            NORTH
          </text>
          <text x="472" y="311" transform="rotate(-75 472 311)">
            YAMUNA
          </text>
        </g>
        <path fill="#24465b" d="M530 46l7 21-7-5-7 5Z" />
        <text x="525" y="39" fontSize="14">
          N
        </text>
        <line
          x1={x(origin)}
          y1={y(origin)}
          x2={x(focus)}
          y2={y(focus)}
          stroke="#254f70"
          strokeDasharray="6 5"
          strokeWidth={3}
        />
        <circle
          cx={x(origin)}
          cy={y(origin)}
          r="19"
          fill="#185eb6"
          opacity=".16"
        />
        <circle
          cx={x(origin)}
          cy={y(origin)}
          r="9"
          fill="#185eb6"
          stroke="white"
          strokeWidth="3"
        />
      </svg>
      {matches.map((m) => (
        <button
          key={m.site}
          className={"pin " + (m.reasons.length ? "blocked" : "")}
          style={{ left: x(m) / 5.6 + "%", top: y(m) / 4.6 + "%" }}
          aria-pressed={m === focus}
          aria-label={"Inspect " + m.site}
          title={m.site}
          onClick={() => {
            pick(m.site);
            if (window.innerWidth <= 890)
              document
                .querySelector(".detail")
                ?.scrollIntoView({ block: "center" });
          }}
        >
          {m.number}
        </button>
      ))}
    </div>
  );
}
export function Finder({
  sites,
  now,
  busy,
  onSelectionChange,
  verify,
  request,
}: {
  sites: Availability[];
  now: number;
  busy: boolean;
  onSelectionChange: () => void;
  verify: (site: string) => void;
  request: (
    site: string,
    size: number,
    family: boolean,
    origin: number,
  ) => void;
}) {
  const [start, move] = useState(0);
  const [count, edit] = useState("4");
  const [family, toggle] = useState(false);
  const [picked, setPicked] = useState("");
  function pick(site: string) {
    onSelectionChange();
    setPicked(site);
  }
  const size = Number(count);
  const origin = origins[start];
  const matches = rank(sites, origin, size, family, now);
  const eligible = matches.filter((s) => !s.reasons.length);
  const focus =
    matches.find((s) => s.site === picked) ??
    eligible[0] ??
    matches.find(
      (m) =>
        m.reasons.length === 1 && m.reasons.includes("Verification required"),
    ) ??
    matches[0];
  const valid = Number.isSafeInteger(size) && size > 0;
  return (
    <>
      <section className="filters">
        <label>
          Starting point
          <select
            value={start}
            onChange={(e) => {
              move(Number(e.target.value));
              pick("");
            }}
          >
            {origins.map((o, i) => (
              <option key={o.name} value={i}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Group size
          <input
            type="number"
            min="1"
            required
            value={count}
            onChange={(e) => {
              edit(e.target.value);
              pick("");
            }}
          />
        </label>
        <label className="family">
          <input
            type="checkbox"
            checked={family}
            onChange={(e) => {
              toggle(e.target.checked);
              pick("");
            }}
          />{" "}
          Family accommodation
        </label>
      </section>
      <div className="finder">
        <section className="mapPanel">
          <div className="mapHead">
            <b>{origin.name}</b>
            <small>Offline · schematic</small>
          </div>
          <Diagram
            matches={matches}
            origin={origin}
            focus={focus}
            pick={pick}
          />
          <div className="legend">
            <span>Start</span>
            <span>Eligible</span>
            <span>Excluded</span>
          </div>
          <div className="detail">
            <div className="sub">
              {focus === eligible[0]
                ? "Closest eligible shelter"
                : focus.reasons.length
                  ? "Unavailable for this group"
                  : "Alternative shelter"}
            </div>
            <h2>
              {focus.site}{" "}
              <small>· {focus.km.toFixed(2)} km straight-line</small>
            </h2>
            <div>
              {focus.free} of {focus.total} free ·{" "}
              {focus.family ? "Families welcome" : "Adults only"}
            </div>
            <small>{ageLabel(focus.reported, now)}</small>
            {!focus.reasons.length && warning(focus.reported, now) && (
              <small className="reportWarning">
                {warning(focus.reported, now)}
              </small>
            )}
            {focus.reasons.length === 1 &&
              focus.reasons.includes("Verification required") && (
                <button
                  disabled={busy || !!focus.asked}
                  onClick={() => verify(focus.site)}
                >
                  {focus.asked
                    ? "Verification requested"
                    : "Ask operator to verify"}
                </button>
              )}
            {focus.reasons.length ? (
              <p>{focus.reasons.join(" · ")}</p>
            ) : (
              <button
                disabled={busy}
                onClick={() => {
                  pick(focus.site);
                  request(focus.site, size, family, start);
                }}
              >
                Request stay at{" "}
                {focus.site[0].toUpperCase() + focus.site.slice(1)} →
              </button>
            )}
          </div>
        </section>
        <section className="options">
          <div className="top">
            <strong>Nearby shelters</strong>
            <span aria-live="polite">
              {eligible.length} of {matches.length} eligible
            </span>
          </div>
          {!valid ? (
            <div role="alert">Enter a positive whole group size.</div>
          ) : (
            !eligible.length && (
              <div role="status">
                No verified match for the entire group.{" "}
                {sites.every((s) => s.total < size)
                  ? "The group exceeds the total capacity of every shelter."
                  : "Ask an operator to check availability."}
              </div>
            )
          )}
          {matches.map((m) => (
            <button
              key={m.site}
              className="option"
              aria-pressed={m === focus}
              onClick={() => {
                pick(m.site);
                if (window.innerWidth <= 890)
                  document
                    .querySelector(".detail")
                    ?.scrollIntoView({ block: "center" });
              }}
            >
              <span className={m.reasons.length ? "badge blocked" : "badge"}>
                {m.number}
              </span>
              <span>
                <b>{m.site}</b> · {m.free} free
                <small>
                  {m.asked && m.reasons.length === 1
                    ? "Verification requested"
                    : m.reasons.join(" · ") ||
                      (m === eligible[0] ? "Recommended" : "Alternative")}
                </small>
              </span>
              <span>
                {m.km.toFixed(2)} km<small>{ageLabel(m.reported, now)}</small>
              </span>
            </button>
          ))}
          <footer>
            Reports expire after {freshnessMinutes} minutes in this simulation.
            A request holds no places until approval.
          </footer>
        </section>
      </div>
    </>
  );
}
