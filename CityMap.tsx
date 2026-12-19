import { labels, pinAt } from "./locations.ts";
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
const central = catalog.slice(0, 6);
const shelterBounds = L.latLngBounds(central.map(coords));
const clusterBelow = 11.75;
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
    }
    for (const site of level < clusterBelow
      ? catalog.slice(central.length)
      : catalog) {
      const c = map.project(coords(site));
      occupied.push(L.bounds(c.subtract([20, 41]), c.add([20, 4])));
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
function frame(map: L.Map, origin: Point, focus: Point) {
  const local =
    shelterBounds.pad(0.2).contains(coords(origin)) &&
    shelterBounds.contains(coords(focus));
  const all = L.latLngBounds(
    local
      ? [...central.map(coords), coords(origin)]
      : [coords(origin), coords(focus)],
  );
  const small = map.getSize().x < 520;
  const pad = small ? 25 : 64;
  map.fitBounds(all, {
    maxZoom: 14,
    paddingTopLeft: [pad, small ? 96 : 92],
    paddingBottomRight: [small ? 38 : 85, small ? 74 : 42],
    animate: false,
  });
}
function resize(map: L.Map, origin: Point, focus: Point) {
  const overview = map.getZoom() === map.getMinZoom();
  // Keep the current neighbourhood when expanding a manually panned map.
  const exploring =
    map.getZoom() != null && !map.getBounds().contains(coords(origin));
  map.invalidateSize({ animate: false });
  // The old desktop minimum would otherwise clamp the fit calculation on phones.
  map.setMinZoom(0);
  // Fit the whole outline between the top label and the mobile toolbar.
  const inset = window.matchMedia("(max-width: 850px)").matches ? 134 : 64;
  map.setMinZoom(map.getBoundsZoom(bounds, false, L.point(32, inset)));
  if (overview) showDelhi(map);
  else if (!exploring) frame(map, origin, focus);
}
function showDelhi(map: L.Map) {
  map.setView(bounds.getCenter(), map.getMinZoom(), { animate: false });
}

export function CityMap({
  matches,
  relocate,
  origin,
  focus,
  pick,
  selection,
  manual,
}: {
  selection: number;
  manual: boolean;
  matches: Match[];
  relocate: (pin: Point) => void;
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
  const [notice, warn] = useState("");
  const current = useRef({ origin, focus, relocate });
  current.current = { origin, focus, relocate };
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
      inertia: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      markerZoomAnimation: false,
      scrollWheelZoom: true,
      preferCanvas: true,
    });
    map.on("zoomend zoomlevelschange", () => {
      if (map.getZoom() == null) return;
      zoom(map.getZoom());
      setOverview(map.getZoom() === map.getMinZoom());
    });
    resize(map, current.current.origin, current.current.focus);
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
    const start = L.marker(coords(current.current.origin), {
      keyboard: false,
      draggable: true,
      autoPan: true,
      zIndexOffset: 1800,
      title: "Drag to change starting point",
      icon: L.divIcon({ className: "userDot", iconSize: [28, 28] }),
    }).addTo(map);
    let pending: number | undefined;
    const cancel = () => window.clearTimeout(pending);
    function drop({ lat, lng }: L.LatLng) {
      const point = pinAt({ lat, lon: lng });
      start.setLatLng(coords(point ?? current.current.origin));
      warn(point ? "" : "Choose a point inside the Delhi boundary.");
      if (point) current.current.relocate(point);
    }
    // Keep double-click zoom and panning independent of choosing a start.
    function schedule(point: L.LatLng) {
      cancel();
      pending = window.setTimeout(() => drop(point), 300);
    }
    map.on("click", (event: L.LeafletMouseEvent) => schedule(event.latlng));
    // Chromium can redirect a nearby background tap to a button and adjust
    // the click coordinates. Preserve the original touch on the map surface.
    const surface = map.getContainer();
    let touch: PointerEvent | undefined;
    function remember(event: PointerEvent) {
      touch =
        event.pointerType === "touch" && event.isPrimary ? event : undefined;
    }
    function correctTap(event: MouseEvent) {
      const down = touch;
      touch = undefined;
      if (!down || event.detail === 0 || event.timeStamp - down.timeStamp > 700)
        return;
      if (!(
        event.target instanceof Element &&
        event.target.closest(".marker,.cluster")
      ))
        return;
      if (document.elementFromPoint(down.clientX, down.clientY) !== surface)
        return;
      event.stopPropagation();
      schedule(map.mouseEventToLatLng(down));
    }
    surface.addEventListener("pointerdown", remember, true);
    surface.addEventListener("click", correctTap, true);
    map.on("dblclick zoomstart dragstart", cancel);
    start.on("dragstart", cancel);
    start.on("dragend", () => drop(start.getLatLng()));
    const line = L.polyline([], {
      dashArray: "5 6",
      weight: 3,
      interactive: false,
      color: "#2267db",
    }).addTo(map);
    engine.current = { map, start, line, markers };
    const observer = new ResizeObserver(() =>
      resize(map, current.current.origin, current.current.focus),
    );
    observer.observe(host.current!);
    return () => {
      cancel();
      surface.removeEventListener("pointerdown", remember, true);
      surface.removeEventListener("click", correctTap, true);
      observer.disconnect();
      map.remove();
      engine.current = null;
    };
  }, [mounts, cluster]);
  useLayoutEffect(() => {
    warn("");
    frame(engine.current!.map, origin, current.current.focus);
  }, [origin]);
  useLayoutEffect(() => {
    const { start, line, map, markers } = engine.current!;
    start.setLatLng(coords(origin));
    line.setLatLngs([coords(origin), coords(focus)]);
    for (const [site, marker] of markers)
      marker.setZIndexOffset(site === focus.site ? 1200 : 0);
    if (map.getZoom() < clusterBelow) {
      if (manual) map.setView(coords(focus), 13, { animate: false });
      else if (!map.getBounds().contains(coords(focus)))
        frame(map, origin, focus);
      return;
    }
    const small = map.getSize().x < 520;
    map.panInside(coords(focus), {
      paddingTopLeft: small ? [21, 72] : [80, 77],
      paddingBottomRight: small ? [24, 65] : [90, 35],
      animate: false,
    });
  }, [origin, focus.site, selection, manual]);
  const fit = () => frame(engine.current!.map, origin, focus);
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
      {notice && (
        <div className="pinNotice" role="alert">
          {notice}
        </div>
      )}
      {level < clusterBelow &&
        createPortal(
          <button
            type="button"
            className="cluster"
            aria-label={`Zoom to ${central.length} shelters`}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              frame(engine.current!.map, central[0], central[1]);
            }}
          >
            {central.length}
          </button>,
          cluster,
        )}
      {matches
        .filter((m) => level >= clusterBelow || m.number > central.length)
        .map((m) =>
          createPortal(
            <button
              type="button"
              className={"marker" + (m.reasons.length ? " excluded" : "")}
              aria-pressed={m.site === focus.site}
              aria-label={"Inspect " + m.site}
              aria-description={m.reasons.join(", ") || m.free + " places free"}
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
          title="Fit start and shelter"
          aria-label="Fit start and shelter"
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
        <span>{origin.name}</span>
        <button
          type="button"
          className="extent"
          onClick={() => (overview ? fit() : showDelhi(engine.current!.map))}
        >
          <MapIcon size={15} aria-hidden="true" />
          {overview ? "Nearby" : "All Delhi"}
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
