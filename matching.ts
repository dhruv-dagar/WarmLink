// Shared by the volunteer view and the server. All locations are demo fixtures.
export type Point = { lat: number; lon: number };
export const origins = [
  { name: "Delhi Gate", lat: 28.641, lon: 77.239 },
  { name: "Karol Bagh", lat: 28.652, lon: 77.19 },
  { name: "India Gate", lat: 28.613, lon: 77.229 },
];
export const catalog = [
  {
    site: "yamuna",
    operator: 2,
    lat: 28.65,
    lon: 77.256,
    total: 5,
    family: true,
    age: 6,
  },
  {
    site: "ridge",
    operator: 3,
    lat: 28.663,
    lon: 77.177,
    total: 8,
    family: true,
    age: 12,
  },
  {
    site: "lotus",
    operator: 6,
    lat: 28.644,
    lon: 77.229,
    total: 2,
    family: true,
    age: 9,
  },
  {
    site: "peepal",
    operator: 7,
    lat: 28.632,
    lon: 77.246,
    total: 10,
    family: true,
    age: 125,
  },
  {
    site: "gulmohar",
    operator: 8,
    lat: 28.618,
    lon: 77.208,
    total: 7,
    family: false,
    age: 4,
  },
  {
    site: "neem",
    operator: 9,
    lat: 28.605,
    lon: 77.264,
    total: 12,
    family: true,
    age: null,
  },
];
export type Availability = {
  site: string;
  free: number;
  total: number;
  reported: number | null;
  asked?: number | null;
};
export const freshnessMinutes = 60;

export function needsVerification(reported: number | null, now: number) {
  return (
    reported === null ||
    !Number.isFinite(reported) ||
    reported > now ||
    now - reported >= freshnessMinutes * 60000
  );
}
export function warning(reported: number | null, now: number) {
  if (needsVerification(reported, now)) return "Verification required";
  const left = Math.ceil(freshnessMinutes - (now - reported!) / 60000);
  return left <= 10 ? "Report expires in " + left + " min" : "";
}

export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function ageLabel(reported: number | null, now: number) {
  if (reported === null) return "No report";
  if (reported > now) return "Invalid timestamp";
  const mins = Math.floor((now - reported) / 60000);
  return mins === 0 ? "Updated just now" : "Updated " + mins + " min ago";
}

export function exclusions(
  s: Availability,
  size: number,
  family: boolean,
  now: number,
) {
  const info = catalog.find((c) => c.site === s.site);
  const reasons: string[] = [];
  if (!info) reasons.push("Unknown site");
  if (!Number.isSafeInteger(size) || size < 1)
    reasons.push("Invalid group size");
  else if (s.free < size) reasons.push("Insufficient capacity");
  if (family && !info?.family) reasons.push("No family accommodation");
  if (needsVerification(s.reported, now)) reasons.push("Verification required");
  return reasons;
}
export function rank(
  sites: Availability[],
  origin: Point,
  size: number,
  family: boolean,
  now: number,
) {
  return sites
    .map((s) => {
      const info = catalog.find((c) => c.site === s.site)!;
      return {
        ...s,
        ...{ lat: info.lat, lon: info.lon, family: info.family },
        number: catalog.indexOf(info) + 1,
        km: distance(origin, info),
        reasons: exclusions(s, size, family, now),
      };
    })
    .sort(
      (a, b) =>
        Number(!!a.reasons.length) - Number(!!b.reasons.length) ||
        a.km - b.km ||
        a.site.localeCompare(b.site, "en"),
    );
}

export function alternative(
  sites: Availability[],
  row: { site: string; origin: number; size: number; family: number },
  now: number,
) {
  const match = rank(
    sites,
    origins[row.origin],
    row.size,
    Boolean(row.family),
    now,
  ).find((m) => m.site !== row.site && !m.reasons.length);
  return match ? { site: match.site, km: match.km, free: match.free } : null;
}
