// Shared by the volunteer view and the server. All locations are demo fixtures.
import {
  distance,
  rowStart,
  type Point,
  type StoredStart,
} from "./locations.ts";
export { origins, distance, type Point } from "./locations.ts";

export function walkingEstimate(km: number) {
  const walkKm = km * 1.3;
  return { km: walkKm, minutes: Math.ceil((walkKm * 60) / 4) };
}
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
  // Dwarka, Narela, Rohini, Najafgarh, Badarpur and Dilshad Garden.
  {
    site: "amaltas",
    operator: 10,
    lat: 28.607,
    lon: 77.048,
    total: 6,
    family: true,
    age: 7,
  },
  {
    site: "kesar",
    operator: 11,
    lat: 28.849,
    lon: 77.097,
    total: 8,
    family: true,
    age: 10,
  },
  {
    site: "chinar",
    operator: 12,
    lat: 28.723,
    lon: 77.122,
    total: 5,
    family: true,
    age: 8,
  },
  {
    site: "banyan",
    operator: 13,
    lat: 28.619,
    lon: 76.988,
    total: 7,
    family: true,
    age: 5,
  },
  {
    site: "palash",
    operator: 14,
    lat: 28.501,
    lon: 77.312,
    total: 6,
    family: false,
    age: 9,
  },
  {
    site: "champa",
    operator: 15,
    lat: 28.687,
    lon: 77.327,
    total: 8,
    family: true,
    age: 11,
  },
];
export function siteName(site: string) {
  return site.charAt(0).toUpperCase() + site.slice(1);
}
export type Availability = {
  site: string;
  free: number;
  total: number;
  reported: number | null;
  asked?: number | null;
  unavailable?: number;
  closed?: number;
  revision?: number;
  held?: number;
  checked?: number;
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
  if (s.closed) return ["Temporarily closed"];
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
  row: StoredStart & { site: string; size: number; family: number },
  now: number,
) {
  const match = rank(
    sites,
    rowStart(row),
    row.size,
    Boolean(row.family),
    now,
  ).find((m) => m.site !== row.site && !m.reasons.length);
  return match ? { site: match.site, km: match.km, free: match.free } : null;
}
