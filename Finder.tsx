import React, { useState } from "react";
import {
  ageLabel,
  warning,
  walkingEstimate,
  rank,
  freshnessMinutes,
  type Availability,
} from "./matching.ts";
import { describeStart, type Start } from "./locations.ts";
import { StartSearch } from "./StartSearch.tsx";
import { holdMs, minute } from "./clock.ts";
import "./finder.css";
const CityMap = React.lazy(() =>
  import("./CityMap.tsx").then((m) => ({ default: m.CityMap })),
);
import {
  Footprints,
  Users,
  HouseHeart,
  ArrowRight,
  Clock3,
} from "lucide-react";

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
  request: (site: string, size: number, family: boolean, origin: Start) => void;
}) {
  const [start, move] = useState<Start>(0);
  function relocate(location: Start) {
    move(location);
    pick("");
  }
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
  const origin = React.useMemo(() => describeStart(start), [start]);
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
  const walk = walkingEstimate(focus.km);
  const valid = Number.isSafeInteger(size) && size > 0;
  return (
    <>
      <section className="filters">
        <StartSearch name={origin.name} choose={relocate} />
        <label>
          <Users size={18} />
          Group size
          <input
            type="number"
            min="1"
            aria-invalid={!valid}
            aria-describedby={valid ? undefined : "group-error"}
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
      <p className="pinHint">
        Tap inside Delhi or drag the blue dot to change your start. Use
        fictional locations only.
      </p>
      <a href="#selected-shelter" className="skip">
        Skip map to shelter details
      </a>
      <div className="finder">
        <section className="mapPanel">
          <React.Suspense
            fallback={<div className="city">Loading Delhi map…</div>}
          >
            <CityMap
              matches={matches}
              relocate={relocate}
              origin={origin}
              selection={selection}
              manual={!!picked}
              focus={focus}
              pick={pick}
            />
          </React.Suspense>
          <div className="legend">
            <span>Start</span>
            <span>Selected</span>
            <span>Eligible</span>
            <span>Excluded</span>
          </div>
          <div
            className="detail"
            id="selected-shelter"
            tabIndex={-1}
            aria-live="polite"
          >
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
              <div className="walk">
                <Footprints size={17} /> Est. walk · {walk.km.toFixed(2)} km ·{" "}
                {walk.minutes} min
              </div>
              {walk.minutes > holdMs / minute && !focus.reasons.length && (
                <small className="reportWarning">
                  The estimated walk exceeds the {holdMs / minute}-minute hold.
                  Ask the operator about an extension.
                </small>
              )}
              <div>
                {focus.free} of {focus.total} free ·{" "}
                {focus.family ? "Families welcome" : "Adults only"}
              </div>
              {!!focus.unavailable && (
                <small>
                  {focus.unavailable}{" "}
                  {focus.unavailable === 1 ? "place" : "places"} unavailable for
                  maintenance
                </small>
              )}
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
            <div id="group-error" role="alert">
              Enter a positive whole group size.
            </div>
          ) : (
            !eligible.length && (
              <div role="status">
                No verified match for the entire group.{" "}
                {sites.every((s) => s.total < size)
                  ? "The group exceeds the total capacity of every shelter."
                  : sites.every((s) => s.closed)
                    ? "All shelters are temporarily closed."
                    : "Ask an operator to check availability."}
              </div>
            )
          )}
          {matches.map((m) => (
            <button
              key={m.site}
              className="option"
              aria-pressed={m === focus}
              onClick={(e) => {
                pick(m.site);
                const detail = document.getElementById("selected-shelter");
                if (e.detail === 0) detail?.focus({ preventScroll: true });
                if (e.detail === 0 || window.innerWidth < 1050)
                  detail?.scrollIntoView({ block: "center" });
              }}
            >
              <span className={m.reasons.length ? "badge blocked" : "badge"}>
                {m.number}
              </span>
              <span>
                <b>{m.site}</b> · {m.free} free
                <small>
                  {m.asked &&
                  m.reasons.includes("Verification required") &&
                  m.reasons.length === 1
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
              approval holds places. Walking estimates use 1.3 × straight-line
              distance at 4 km/h. No route or crossing data.
            </span>
          </footer>
        </section>
      </div>
    </>
  );
}
