import { minute } from "./clock.ts";
import { siteName, needsVerification, type Availability } from "./matching.ts";

export type QueueItem = {
  id: number;
  site: string;
  size: number;
  expires: number | null;
  status: string;
  redirected: number;
};
export type TrendPoint = {
  start: number;
  requested: number;
  allocated: number;
};
export const intervals = [10, 60] as const;
export const bucketCount = 6;

// Align hourly boundaries with Delhi's clock, including across midnight.
export function firstBucket(now: number, width: number) {
  const offset = 330 * minute;
  return (
    Math.floor((now + offset) / width) * width -
    offset -
    (bucketCount - 1) * width
  );
}

export function series(
  points: TrendPoint[],
  now: number,
  minutes: (typeof intervals)[number],
) {
  const width = minutes * minute;
  const first = firstBucket(now, width);
  const values = Array.from({ length: bucketCount }, (_, i) => ({
    start: first + i * width,
    requested: 0,
    allocated: 0,
  }));
  for (const point of points) {
    const i = Math.floor((point.start - first) / width);
    if (!values[i] || point.start > now) continue;
    values[i].requested += point.requested;
    values[i].allocated += point.allocated;
  }
  return values;
}

export function heat(site: Availability, now: number) {
  if (site.closed) return "closed";
  if (needsVerification(site.reported, now)) return "unverified";
  if (!site.free) return "full";
  return site.free * 2 < site.total - (site.unavailable ?? 0)
    ? "limited"
    : "open";
}

type AlertItem = {
  level: "Urgent" | "Review" | "Report";
  title: string;
  detail: string;
  target: string;
  deadline?: number;
};
export const expiringMinutes = 5;
export function overview(
  sites: Availability[],
  rows: QueueItem[],
  now: number,
) {
  const alerts: AlertItem[] = [];
  const targets = new Map(sites.map((s) => [s.site, s]));
  let free = 0,
    held = 0,
    operating = 0,
    checked = 0,
    unverified = 0,
    verified = 0;
  let pending = 0,
    unfulfilled = 0,
    expiring = 0;
  for (const row of rows) {
    const site = targets.get(row.site);
    const target = "request-" + row.id;
    const title =
      "#" + row.id + " · " + siteName(row.site) + " · Group of " + row.size;
    if (
      row.status === "Held" &&
      row.expires !== null &&
      row.expires > now &&
      row.expires <= now + expiringMinutes * minute
    ) {
      expiring++;
      alerts.push({
        level: "Urgent",
        deadline: row.expires,
        title,
        detail:
          "Hold expires in " + Math.ceil((row.expires - now) / minute) + " min",
        target,
      });
    } else if (row.status === "Pending") {
      pending++;
      if (
        site &&
        (site.closed ||
          site.free < row.size ||
          needsVerification(site.reported, now))
      ) {
        alerts.push({
          level: "Review",
          title,
          detail: site.closed
            ? "Pending at a closed shelter"
            : site.free < row.size
              ? "Pending · insufficient places"
              : "Pending · verification needed",
          target,
        });
      }
    } else if (
      !row.redirected &&
      ["Conflict", "Expired", "Declined"].includes(row.status)
    ) {
      unfulfilled++;
      alerts.push({
        level: "Review",
        title,
        detail: row.status + " · no follow-up request",
        target,
      });
    }
  }
  for (const s of sites) {
    // A closure blocks intake. Existing occupants still need their beds.
    operating += s.total - (s.unavailable ?? 0);
    checked += s.checked ?? 0;
    held += s.held ?? 0;
    const status = heat(s, now);
    const target = "report-" + s.site;
    if (status === "closed") continue;
    if (status === "unverified") {
      unverified++;
      alerts.push({
        level: s.asked != null ? "Review" : "Report",
        title: siteName(s.site),
        detail:
          s.asked != null
            ? "Volunteer requested verification"
            : s.reported === null
              ? "No availability report"
              : "Availability report expired",
        target,
      });
    } else {
      verified++;
      free += s.free;
    }
  }
  const order = { Urgent: 0, Review: 1, Report: 2 };
  alerts.sort(
    (a, b) =>
      order[a.level] - order[b.level] || (a.deadline ?? 0) - (b.deadline ?? 0),
  );
  return {
    free,
    verified,
    operating,
    checked,
    held,
    occupancy: operating ? Math.round((100 * checked) / operating) : null,
    pending,
    expiring,
    unverified,
    unfulfilled,
    alerts,
  };
}
