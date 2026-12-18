import { useRef, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import { Maximize2, Minimize2, Plus, Minus, Scan } from "lucide-react";
import "leaflet/dist/leaflet.css";
import city from "./delhi.json" with { type: "json" };
import { catalog, type Point, type rank } from "./matching.ts";
import "./city.css";

type Match = ReturnType<typeof rank>[number];
const coords = (p: Point): L.LatLngTuple => [p.lat, p.lon];
const bounds = L.latLngBounds(city.bounds as L.LatLngTuple[]);
const labels: [string, number, number][] = [
  ["Karol Bagh", 28.652, 77.193],
  ["Old Delhi", 28.659, 77.23],
  ["Connaught Place", 28.631, 77.2167],
  ["New Delhi", 28.616, 77.212],
  ["Civil Lines", 28.683, 77.229],
  ["Rajinder Nagar", 28.636, 77.179],
  ["Paharganj", 28.644, 77.211],
  ["India Gate", 28.612, 77.235],
  ["Lodhi Garden", 28.594, 77.221],
  ["Shahdara", 28.674, 77.289],
  ["Patel Nagar", 28.65, 77.158],
  ["Yamuna", 28.631, 77.262],
  ["Mayur Vihar", 28.605, 77.296],
  ["Anand Vihar", 28.652, 77.31],
  ["Lajpat Nagar", 28.568, 77.24],
  ["Punjabi Bagh", 28.667, 77.126],
  ["Delhi Cantt", 28.594, 77.145],
  ["Vasant Vihar", 28.56, 77.16],
  ["Ashok Vihar", 28.69, 77.18],
  ["Rohini", 28.71, 77.12],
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

// SVG path data is generated from an attributed local extract. No tile provider.
function baseLayer(map: L.Map) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${city.width} ${city.height}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const key of [
    "park",
    "water",
    "river",
    "lane",
    "road",
    "rail",
    "casing",
    "main",
  ] as const) {
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("class", "geo-" + key);
    path.setAttribute("d", city[key === "casing" ? "main" : key]);
    path.setAttribute("vector-effect", "non-scaling-stroke");
    svg.appendChild(path);
  }
  L.svgOverlay(svg, bounds, { pane: "tilePane", interactive: false }).addTo(
    map,
  );
  for (const [text, lat, lng] of labels) {
    const label = document.createElement("span");
    label.textContent = text;
    L.marker([lat, lng], {
      keyboard: false,
      interactive: false,
      pane: "shadowPane",
      icon: L.divIcon({
        html: label,
        className: "district" + (text === "Yamuna" ? " waterName" : ""),
        iconSize: [0, 0],
      }),
    }).addTo(map);
  }
}
function frame(map: L.Map, origin: Point) {
  const all = L.latLngBounds([...catalog.map(coords), coords(origin)]);
  const small = map.getSize().x < 520;
  const pad = small ? 25 : 64;
  map.fitBounds(all, {
    paddingTopLeft: [pad, small ? 96 : 92],
    paddingBottomRight: [small ? 38 : 85, small ? 74 : 42],
    animate: false,
  });
}
function resize(map: L.Map, origin: Point) {
  map.invalidateSize({ pan: false });
  // The old desktop minimum would otherwise clamp the fit calculation on phones.
  map.setMinZoom(0);
  const min = Math.ceil(map.getBoundsZoom(bounds, true) * 4) / 4;
  map.setMinZoom(Math.max(11.75, min));
  frame(map, origin);
}

export function CityMap({
  matches,
  origin,
  focus,
  pick,
  selection,
}: {
  selection: number;
  matches: Match[];
  origin: Point & { name: string };
  focus: Match;
  pick: (s: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<{
    map: L.Map;
    start: L.Marker;
    line: L.Polyline;
    markers: Map<string, L.Marker>;
  } | null>(null);
  const [mounts] = useState(
    () => new Map(catalog.map((p) => [p.site, document.createElement("div")])),
  );
  const [expanded, expand] = useState(false);
  const [level, zoom] = useState(13);
  const current = useRef(origin);
  current.current = origin;
  useLayoutEffect(() => {
    const map = L.map(host.current!, {
      zoomControl: false,
      attributionControl: false,
      zoomSnap: 0.25,
      zoomDelta: 0.75,
      maxBounds: bounds,
      maxBoundsViscosity: 1,
      maxZoom: 16,
      zoomAnimation: false,
      markerZoomAnimation: false,
      scrollWheelZoom: true,
      preferCanvas: true,
    });
    map.on("zoomend", () => zoom(map.getZoom()));
    resize(map, current.current);
    baseLayer(map);
    L.control
      .scale({ imperial: false, maxWidth: 84, position: "bottomleft" })
      .addTo(map);
    const markers = new Map<string, L.Marker>();
    for (const site of catalog) {
      const icon = L.divIcon({
        className: "anchor",
        iconSize: [0, 0],
        html: mounts.get(site.site)!,
      });
      markers.set(
        site.site,
        L.marker(coords(site), {
          icon,
          keyboard: false,
          bubblingMouseEvents: false,
        }).addTo(map),
      );
    }
    const start = L.marker(coords(current.current), {
      keyboard: false,
      interactive: false,
      icon: L.divIcon({ className: "userDot", iconSize: [18, 18] }),
    }).addTo(map);
    const line = L.polyline([], {
      dashArray: "5 6",
      weight: 3,
      interactive: false,
      color: "#2267db",
    }).addTo(map);
    engine.current = { map, start, line, markers };
    const observer = new ResizeObserver(() => resize(map, current.current));
    observer.observe(host.current!);
    return () => {
      observer.disconnect();
      map.remove();
      engine.current = null;
    };
  }, [mounts]);
  useLayoutEffect(() => {
    frame(engine.current!.map, origin);
  }, [origin]);
  useLayoutEffect(() => {
    const { start, line, map, markers } = engine.current!;
    start.setLatLng(coords(origin));
    line.setLatLngs([coords(origin), coords(focus)]);
    for (const [site, marker] of markers)
      marker.setZIndexOffset(site === focus.site ? 1200 : 0);
    const small = map.getSize().x < 520;
    map.panInside(coords(focus), {
      paddingTopLeft: small ? [21, 72] : [80, 77],
      paddingBottomRight: small ? [24, 65] : [90, 35],
      animate: false,
    });
  }, [origin, focus.site, selection]);
  const fit = () => frame(engine.current!.map, origin);
  return (
    <div
      className={"city" + (expanded ? " expanded" : "")}
      data-detail={level >= 14 ? "near" : level < 12.5 ? "far" : "mid"}
    >
      <div
        ref={host}
        className="canvas"
        role="region"
        aria-label="Delhi shelter map. Use arrows to pan and plus or minus to zoom."
      />
      {matches.map((m) =>
        createPortal(
          <button
            type="button"
            className={"marker" + (m.reasons.length ? " excluded" : "")}
            aria-pressed={m.site === focus.site}
            aria-label={"Inspect " + m.site}
            title={m.site + " · " + (m.reasons.join(" · ") || m.free + " free")}
            onFocus={(e) => {
              if (e.currentTarget.matches(":focus-visible"))
                engine.current?.map.panInside(coords(m), {
                  padding: [85, 85],
                  animate: false,
                });
            }}
            onClick={() => pick(m.site)}
          >
            <span>{m.number}</span>
            {m.site === focus.site && (
              <strong>
                {m.site[0].toUpperCase() + m.site.slice(1)} · {m.free} free
              </strong>
            )}
          </button>,
          mounts.get(m.site)!,
          m.site,
        ),
      )}
      <div className="tools">
        <button
          type="button"
          title="Zoom in"
          aria-label="Zoom in"
          onClick={() => engine.current?.map.zoomIn()}
        >
          <Plus />
        </button>
        <button
          type="button"
          title="Zoom out"
          aria-label="Zoom out"
          onClick={() => engine.current?.map.zoomOut()}
        >
          <Minus />
        </button>
        <button
          type="button"
          title="Show all shelters"
          aria-label="Show all shelters"
          onClick={fit}
        >
          <Scan />
        </button>
        <button
          type="button"
          title={expanded ? "Shrink map" : "Expand map"}
          aria-label={expanded ? "Shrink map" : "Expand map"}
          aria-pressed={expanded}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div className="mapLabel">
        <i />
        {origin.name}
      </div>
      <a
        className="credit"
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
      >
        © OpenStreetMap contributors
      </a>
    </div>
  );
}
