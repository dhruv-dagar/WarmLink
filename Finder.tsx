import React, { useState } from "react";
import {
  ageLabel,
  warning,
  origins,
  rank,
  freshnessMinutes,
  type Availability,
} from "./matching.ts";
import "./finder.css";
const CityMap = React.lazy(() =>
  import("./CityMap.tsx").then((m) => ({ default: m.CityMap })),
);
import { MapPinned, Users, HouseHeart, ArrowRight, Clock3 } from "lucide-react";

export function Finder({
  feedback,
  sites,
  now,
  busy,
  onSelectionChange,
  verify,
  request,
}: {
  feedback: React.ReactNode;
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
  const [selection, refreshSelection] = useState(0);
  const [picked, setPicked] = useState("");
  function pick(site: string) {
    onSelectionChange();
    refreshSelection((value) => value + 1);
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
          <MapPinned size={18} />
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
          <Users size={18} />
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
          <React.Suspense
            fallback={<div className="city">Loading Delhi map…</div>}
          >
            <CityMap
              matches={matches}
              origin={origin}
              selection={selection}
              focus={focus}
              pick={pick}
            />
          </React.Suspense>
          <div className="legend">
            <span>Start</span>
            <span>Selected</span>
            <span>Eligible</span>
            <span>Excluded</span>
            <small>Delhi · Offline map</small>
          </div>
          <div className="detail" aria-live="polite">
            <div className="facts">
              <div className="sub">
                {focus === eligible[0]
                  ? "Closest eligible shelter"
                  : focus.reasons.length
                    ? "Unavailable for this group"
                    : "Alternative shelter"}
              </div>
              <h2>
                {focus.site} shelter{" "}
                <small>{focus.km.toFixed(2)} km straight-line</small>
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
            </div>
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
                {focus.site[0].toUpperCase() + focus.site.slice(1)}{" "}
                <ArrowRight size={18} />
              </button>
            )}
            {feedback}
          </div>
        </section>
        <section className="options">
          <div className="top">
            <strong>
              <HouseHeart size={19} /> Nearby shelters
            </strong>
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
                if (window.innerWidth < 1050)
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
            <Clock3 size={17} />
            <span>
              Reports expire after {freshnessMinutes} minutes. Only operator
              approval holds places.
            </span>
          </footer>
        </section>
      </div>
    </>
  );
}
