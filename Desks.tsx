import {
  BedDouble,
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
          {held} held · {checked} checked in
        </span>
      </div>
      <div className="beds" aria-hidden="true">
        {Array.from({ length: site.total }, (_, i) => (
          <span
            key={i}
            className={
              i < checked ? "occupied" : i < checked + held ? "reserved" : ""
            }
          >
            <BedDouble size={20} />
          </span>
        ))}
      </div>
      <Report site={site} now={now} />
      <button onClick={verify} disabled={disabled}>
        Verify {site.free} free
      </button>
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
        Only the assigned operator may confirm a stay. A current report and
        enough free places are also required.
      </small>
    </section>
  );
}

export function Network({
  sites,
  now,
}: {
  sites: Availability[];
  now: number;
}) {
  const verified = sites.filter((s) => !needsVerification(s.reported, now));
  const total = verified.reduce((sum, s) => sum + s.free, 0);
  return (
    <section className="network">
      <div className="top">
        <strong>Shelter reports</strong>
        <span>
          {verified.length} of {sites.length} verified · {total} verified places
          free
        </span>
      </div>
      {sites.map((s) => {
        const current = !needsVerification(s.reported, now);
        const Icon =
          s.asked != null ? CircleAlert : current ? CheckCircle2 : Clock3;
        return (
          <div className="networkRow" key={s.site}>
            <b>
              <Icon size={17} className={current ? "current" : ""} />
              {siteName(s.site)}
            </b>
            <span>
              {s.free} of {s.total} free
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
