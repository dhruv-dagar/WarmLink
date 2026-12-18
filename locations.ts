import boundary from "./boundary.json" with { type: "json" };
// Keep order stable. These labels set map priority and supply persisted search IDs.
export const labels: [string, number, number][] = [
  ["Narela", 28.8426, 77.0918],
  ["Najafgarh", 28.6123, 76.9824],
  ["Mehrauli", 28.5218, 77.1783],
  ["Rohini", 28.7162, 77.1171],
  ["Dwarka", 28.6007, 77.0429],
  ["Shahdara", 28.6773, 77.2903],
  ["Bawana", 28.7997, 77.0329],
  ["Badarpur", 28.4942, 77.3069],
  ["Asola", 28.4531, 77.1848],
  ["Mundka", 28.6804, 77.0304],
  ["Alipur", 28.7973, 77.1387],
  ["Chhawla", 28.5623, 77.0037],
  ["Mundhela Kalan", 28.6118, 76.8953],
  ["Tikri Kalan", 28.683, 76.9695],
  ["Kapashera", 28.5273, 77.0823],
  ["Khera Kalan", 28.7748, 77.1163],
  ["Saket", 28.5244, 77.2137],
  ["Dilshad Garden", 28.6807, 77.3221],
  ["Ghazipur", 28.6303, 77.3203],
  ["Auchandi", 28.8203, 76.9956],
  ["Jharoda Kalan", 28.6533, 76.9526],
  ["Karol Bagh", 28.652, 77.193],
  ["Old Delhi", 28.659, 77.23],
  ["Connaught Place", 28.631, 77.2167],
  ["New Delhi", 28.616, 77.212],
  ["Civil Lines", 28.683, 77.229],
  ["Rajinder Nagar", 28.636, 77.179],
  ["Paharganj", 28.644, 77.211],
  ["India Gate", 28.612, 77.235],
  ["Lodhi Garden", 28.594, 77.221],
  ["Patel Nagar", 28.65, 77.158],
  ["Yamuna", 28.631, 77.262],
  ["Mayur Vihar", 28.605, 77.296],
  ["Anand Vihar", 28.652, 77.31],
  ["Lajpat Nagar", 28.568, 77.24],
  ["Punjabi Bagh", 28.667, 77.126],
  ["Delhi Cantt", 28.594, 77.145],
  ["Vasant Vihar", 28.56, 77.16],
  ["Ashok Vihar", 28.69, 77.18],
  ["Kirti Nagar", 28.64, 77.13],
  ["Kalkaji", 28.55, 77.258],
  ["Hauz Khas", 28.55, 77.205],
  ["Janakpuri", 28.62, 77.102],
  ["Model Town", 28.707, 77.192],
  ["Chanakyapuri", 28.596, 77.186],
  ["Daryaganj", 28.648, 77.24],
  ["Shastri Nagar", 28.67, 77.184],
  ["Kashmere Gate", 28.668, 77.228],
  ["Nizamuddin", 28.592, 77.25],
];

export type Point = { lat: number; lon: number };
// IDs are stored with requests. Keep this list append-only.
export const origins = [
  { name: "Delhi Gate", lat: 28.641, lon: 77.239 },
  { name: "Karol Bagh", lat: 28.652, lon: 77.19 },
  { name: "India Gate", lat: 28.613, lon: 77.229 },
  ...labels
    .filter(([name]) => !["Karol Bagh", "India Gate", "Yamuna"].includes(name))
    .map(([name, lat, lon]) => ({ name, lat, lon })),
];
export function distance(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type Start = number | Point;
export type StoredStart = {
  origin: number;
  pinLat?: number | null;
  pinLon?: number | null;
};

// Decode the same single, closed SVG ring used by the offline map.
const deltas = boundary.outline.match(/-?\d+/g)!.map(Number);
const ring: [number, number][] = [];
for (let i = 0, x = 0, y = 0; i < deltas.length; i += 2) {
  x += deltas[i];
  y += deltas[i + 1];
  ring.push([x, y]);
}
const [[south, west], [north, east]] = boundary.bounds;
const merc = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180));
export function insideDelhi({ lat, lon }: Point) {
  if (!(lat >= south && lat <= north && lon >= west && lon <= east))
    return false;
  const x = ((lon - west) / (east - west)) * boundary.width;
  const y =
    ((merc(north) - merc(lat)) / (merc(north) - merc(south))) * boundary.height;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i],
      [bx, by] = ring[j];
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay))
      inside = !inside;
  }
  return inside;
}

// Use a roughly 100 m grid. Near the border choose the closest in-bounds cell.
export function pinAt(value: unknown): Point | null {
  if (
    !value ||
    typeof value !== "object" ||
    !("lat" in value && "lon" in value)
  )
    return null;
  const { lat, lon } = value;
  if (
    typeof lat !== "number" ||
    typeof lon !== "number" ||
    !insideDelhi({ lat, lon })
  )
    return null;
  const a = Math.round(lat * 1000),
    b = Math.round(lon * 1000);
  const rounded = { lat: a / 1000, lon: b / 1000 };
  if (insideDelhi(rounded)) return rounded;
  const candidates: Point[] = [];
  for (let i = a - 1; i <= a + 1; i++)
    for (let j = b - 1; j <= b + 1; j++)
      candidates.push({ lat: i / 1000, lon: j / 1000 });
  return (
    candidates
      .filter(insideDelhi)
      .sort(
        (u, v) => distance(u, { lat, lon }) - distance(v, { lat, lon }),
      )[0] ?? null
  );
}
export function describeStart(start: Start) {
  if (typeof start === "number") return origins[start];
  const closest = origins.reduce((a, b) =>
    distance(a, start) < distance(b, start) ? a : b,
  );
  return { ...start, name: "Pin near " + closest.name };
}
export function rowStart(row: StoredStart) {
  return describeStart(
    row.pinLat != null && row.pinLon != null
      ? { lat: row.pinLat, lon: row.pinLon }
      : row.origin,
  );
}
