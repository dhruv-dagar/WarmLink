import { useState } from "react";
import {
  BedDouble,
  Wrench,
  Settings2,
  ShieldCheck,
  CheckCircle2,
  Clock3,
  CircleAlert,
} from "lucide-react";
import {
  ageLabel,
  warning,
  needsVerification,
  type Availability,
} from "./matching.ts";

const localTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
export function Stamp({ ms }: { ms: number }) {
  const date = new Date(ms);
  return (
    <time
      dateTime={date.toISOString()}
      title={
        date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST"
      }
    >
      {localTime.format(date)} IST
    </time>
  );
}

export function siteName(site: string) {
  return site.charAt(0).toUpperCase() + site.slice(1);
}
export type Permission = { site: string; allowed: boolean };

function Report({ site, now }: { site: Availability; now: number }) {
  const caution = warning(site.reported, now);
  if (site.closed)
    return (
      <div className="report">
        <strong>Temporarily closed</strong>
        <span>Existing stays protected</span>
      </div>
    );
  return (
    <div className="report">
      <span>
        {ageLabel(site.reported, now)}
        {site.reported !== null && (
          <>
            {" "}
            · <Stamp ms={site.reported} />
          </>
        )}
      </span>
      {site.asked != null ? (
        <strong>Volunteer requested verification</strong>
      ) : (
        caution && <strong>{caution}</strong>
      )}
    </div>
  );
}

export function OperatorBanner({
  site,
  now,
  verify,
  disabled,
  held,
  checked,
}: {
  site: Availability;
  now: number;
  verify: () => void;
  disabled: boolean;
  held: number;
  checked: number;
}) {
  return (
    <section className="capacity" aria-label="Your shelter capacity">
      <div className="available">
        <div>
          <b>{site.free}</b> of {site.total} places free
        </div>
        <span>
          {held} held · {checked} checked in · {site.unavailable} unavailable
        </span>
      </div>
      <div className="beds" aria-hidden="true">
        {Array.from({ length: site.total }, (_, i) => (
          <span
            key={i}
            className={
              i < checked
                ? "occupied"
                : i < checked + held
                  ? "reserved"
                  : i >= site.total - (site.unavailable ?? 0)
                    ? "maintenance"
                    : site.closed
                      ? "paused"
                      : ""
            }
          >
            {i >= site.total - (site.unavailable ?? 0) ? (
              <Wrench size={16} />
            ) : (
              <BedDouble size={20} />
            )}
          </span>
        ))}
      </div>
      <Report site={site} now={now} />
      {!site.closed && (
        <button onClick={verify} disabled={disabled}>
          Verify {site.free} free
        </button>
      )}
    </section>
  );
}

export function Permissions({ checks }: { checks: Permission[] }) {
  return (
    <section className="policy">
      <h2>
        <ShieldCheck size={22} /> Cedar access check
      </h2>
      <p>Can you confirm a stay here?</p>
      {checks.map((c) => (
        <div key={c.site}>
          <span>{siteName(c.site)} shelter</span>
          <em className={c.allowed ? "Allow" : "Deny"}>
            {c.allowed ? "Allow" : "Deny"}
          </em>
        </div>
      ))}
      <small>
        Only the assigned operator can edit capacity, close this shelter or
        extend holds. Approvals also require a current report and enough free
        places.
      </small>
    </section>
  );
}

export type NetworkTotals = {
  held: number;
  checked: number;
  maintenance: number;
  closed: number;
};
export function Network({
  analytics,
  sites,
  now,
}: {
  sites: Availability[];
  analytics: NetworkTotals;
  now: number;
}) {
  const verified = sites.filter(
    (s) => !s.closed && !needsVerification(s.reported, now),
  );
  const total = verified.reduce((sum, s) => sum + s.free, 0);
  return (
    <section className="network">
      <div className="top">
        <strong>Shelter reports</strong>
        <span>
          {verified.length} of {sites.length} open & verified · {total} verified
          places free
        </span>
      </div>
      <div className="networkTotals">
        <span>
          <b>{analytics.held}</b> held
        </span>
        <span>
          <b>{analytics.checked}</b> checked in
        </span>
        <span>
          <b>{analytics.maintenance}</b> under maintenance
        </span>
        <span>
          <b>{analytics.closed}</b>{" "}
          {analytics.closed === 1 ? "shelter" : "shelters"} closed
        </span>
      </div>
      {sites.map((s) => {
        const current = !s.closed && !needsVerification(s.reported, now);
        const Icon =
          s.asked != null ? CircleAlert : current ? CheckCircle2 : Clock3;
        return (
          <div
            className="networkRow"
            id={"report-" + s.site}
            tabIndex={-1}
            key={s.site}
          >
            <b>
              <Icon size={17} className={current ? "current" : ""} />
              {siteName(s.site)}
            </b>
            <span>
              {s.free} of {s.total} free
              {!!s.unavailable && (
                <small className="unavailable">
                  {s.unavailable} unavailable
                </small>
              )}
            </span>
            <progress
              aria-label={siteName(s.site) + " free places"}
              value={s.free}
              max={s.total}
            />
            <Report site={s} now={now} />
          </div>
        );
      })}
    </section>
  );
}

export function CapacityEditor({
  site,
  disabled,
  save,
}: {
  site: Availability;
  disabled: boolean;
  save: (capacity: number, closed: boolean) => void;
}) {
  const operating = site.total - (site.unavailable ?? 0);
  const [value, edit] = useState(String(operating));
  const [closed, toggle] = useState(Boolean(site.closed));
  const used = (site.checked ?? 0) + (site.held ?? 0);
  const capacity = Number(value);
  const valid =
    value !== "" &&
    Number.isSafeInteger(capacity) &&
    capacity >= used &&
    capacity <= site.total;
  const changed = capacity !== operating || closed !== Boolean(site.closed);
  return (
    <section className="operations">
      <h2>
        <Settings2 size={21} />
        Shelter settings
      </h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && changed && !disabled) save(capacity, closed);
        }}
      >
        <label htmlFor="operating">Operating capacity</label>
        <div className="editCount">
          <input
            type="number"
            id="operating"
            value={value}
            required
            min={used}
            max={site.total}
            aria-describedby="capacityHint"
            onChange={(e) => edit(e.target.value)}
          />
          <span>of {site.total} places</span>
        </div>
        <small id="capacityHint">
          Reduce capacity for maintenance.{" "}
          {used > 0
            ? `Keep at least ${used} ${used === 1 ? "place" : "places"} for current holds and check-ins.`
            : "No places are committed yet."}
        </small>
        <label className="closeToggle">
          <input
            type="checkbox"
            checked={closed}
            onChange={(e) => toggle(e.target.checked)}
          />
          Temporarily close shelter
        </label>
        <small>
          Closing pauses new requests and approvals. Existing holds can still
          check in.
        </small>
        <div className="previewCount" aria-live="polite">
          {valid ? (
            <>
              {changed ? "After saving" : "Current"} ·{" "}
              {closed ? "Closed" : capacity - used + " free"} ·{" "}
              {site.total - capacity} unavailable
            </>
          ) : (
            <>
              Enter a whole number from {used} to {site.total}.
            </>
          )}
        </div>
        <button disabled={disabled || !changed || !valid}>
          {closed && !site.closed
            ? "Close shelter"
            : !closed && site.closed
              ? "Reopen shelter"
              : "Save capacity"}
        </button>
      </form>
    </section>
  );
}
