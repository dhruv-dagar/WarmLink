import { useRef, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import {
  Maximize2,
  Minimize2,
  Plus,
  Minus,
  Scan,
  Map as MapIcon,
} from "lucide-react";
import "leaflet/dist/leaflet.css";
import city from "./delhi.json" with { type: "json" };
import { catalog, type Point, type rank } from "./matching.ts";
import "./city.css";

type Match = ReturnType<typeof rank>[number];
const coords = (p: Point): L.LatLngTuple => [p.lat, p.lon];
const bounds = L.latLngBounds(city.bounds as L.LatLngTuple[]);
const shelterBounds = L.latLngBounds(catalog.map(coords));
const clusterBelow = 11.75;
// Order determines which place names survive at overview scale.
const labels: [string, number, number][] = [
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

// SVG path data is generated from an attributed local extract. No tile provider.
function baseLayer(map: L.Map) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${city.width} ${city.height}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  for (const key of [
    "land",
    "park",
    "water",
    "river",
    "lane",
    "road",
    "rail",
    "casing",
    "main",
    "outline",
  ] as const) {
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("class", "geo-" + key);
    path.setAttribute(
      "d",
      city[key === "casing" ? "main" : key === "land" ? "outline" : key],
    );
    path.setAttribute("vector-effect", "non-scaling-stroke");
    svg.appendChild(path);
  }
  L.svgOverlay(svg, bounds, { pane: "tilePane", interactive: false }).addTo(
    map,
  );
  const names = labels.map(([text, lat, lng]) => {
    const label = document.createElement("span");
    label.textContent = text;
    return L.marker([lat, lng], {
      keyboard: false,
      interactive: false,
      pane: "shadowPane",
      icon: L.divIcon({
        html: label,
        className: "district" + (text === "Yamuna" ? " waterName" : ""),
        iconSize: [0, 0],
      }),
    }).addTo(map);
  });
  // Compare projected positions only on zoom. Panning keeps labels stable.
  function placeNames() {
    const level = map.getZoom();
    const occupied: L.Bounds[] = [];
    if (level < clusterBelow) {
      const c = map.project(shelterBounds.getCenter());
      occupied.push(L.bounds(c.subtract([22, 22]), c.add([22, 22])));
    } else {
      for (const site of catalog) {
        const c = map.project(coords(site));
        occupied.push(L.bounds(c.subtract([20, 41]), c.add([20, 4])));
      }
    }
    for (const [i, marker] of names.entries()) {
      const c = map.project(marker.getLatLng());
      const half = L.point(labels[i][0].length * 4.3 + 5, 10);
      const rect = L.bounds(c.subtract(half), c.add(half));
      const hidden = occupied.some((other) => other.intersects(rect));
      marker.getElement()!.hidden = hidden;
      if (!hidden) occupied.push(rect);
    }
  }
  placeNames();
  map.on("zoomend", placeNames);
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
  const overview = map.getZoom() === map.getMinZoom();
  // Keep the current neighbourhood when expanding a manually panned map.
  const exploring =
    map.getZoom() != null && !map.getBounds().intersects(shelterBounds);
  map.invalidateSize({ animate: false });
  // The old desktop minimum would otherwise clamp the fit calculation on phones.
  map.setMinZoom(0);
  // Fit the whole outline between the top label and the mobile toolbar.
  const inset = window.matchMedia("(max-width: 850px)").matches ? 134 : 64;
  map.setMinZoom(map.getBoundsZoom(bounds, false, L.point(32, inset)));
  if (overview) showDelhi(map);
  else if (!exploring) frame(map, origin);
}
function showDelhi(map: L.Map) {
  map.setView(bounds.getCenter(), map.getMinZoom(), { animate: false });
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
  const [cluster] = useState(() => document.createElement("div"));
  const [overview, setOverview] = useState(false);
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
      maxBounds: bounds.pad(0.065),
      maxBoundsViscosity: 1,
      maxZoom: 16,
      zoomAnimation: false,
      markerZoomAnimation: false,
      scrollWheelZoom: true,
      preferCanvas: true,
    });
    map.on("zoomend zoomlevelschange", () => {
      if (map.getZoom() == null) return;
      zoom(map.getZoom());
      setOverview(map.getZoom() === map.getMinZoom());
    });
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
    L.marker(shelterBounds.getCenter(), {
      icon: L.divIcon({
        className: "clusterAnchor",
        iconSize: [0, 0],
        html: cluster,
      }),
      keyboard: false,
      bubblingMouseEvents: false,
    }).addTo(map);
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
  }, [mounts, cluster]);
  useLayoutEffect(() => {
    frame(engine.current!.map, origin);
  }, [origin]);
  useLayoutEffect(() => {
    const { start, line, map, markers } = engine.current!;
    start.setLatLng(coords(origin));
    line.setLatLngs([coords(origin), coords(focus)]);
    for (const [site, marker] of markers)
      marker.setZIndexOffset(site === focus.site ? 1200 : 0);
    if (map.getZoom() < clusterBelow) frame(map, origin);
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
      data-detail={
        level < clusterBelow
          ? "city"
          : level >= 14
            ? "near"
            : level < 12.5
              ? "far"
              : "mid"
      }
    >
      <div
        ref={host}
        className="canvas"
        role="region"
        aria-label="Delhi shelter map. Use arrows to pan and plus or minus to zoom."
      />
      {level < clusterBelow
        ? createPortal(
            <button
              type="button"
              className="cluster"
              aria-label={`Zoom to ${matches.length} shelters`}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                fit();
              }}
            >
              {matches.length}
            </button>,
            cluster,
          )
        : matches.map((m) =>
            createPortal(
              <button
                type="button"
                className={"marker" + (m.reasons.length ? " excluded" : "")}
                aria-pressed={m.site === focus.site}
                aria-label={"Inspect " + m.site}
                title={
                  m.site + " · " + (m.reasons.join(" · ") || m.free + " free")
                }
                onFocus={(e) => {
                  if (e.currentTarget.matches(":focus-visible"))
                    engine.current?.map.panInside(coords(m), {
                      padding: [85, 85],
                      animate: false,
                    });
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  // Leaflet treats fast taps on different pins as a map double-tap.
                  e.stopPropagation();
                  pick(m.site);
                }}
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
        <button
          type="button"
          className="extent"
          onClick={() => (overview ? fit() : showDelhi(engine.current!.map))}
        >
          <MapIcon size={15} aria-hidden="true" />
          {overview ? "Shelters" : "All Delhi"}
        </button>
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
