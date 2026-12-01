import { useEffect, useMemo, useRef, useState } from "react";
import type { FeatureGroup, Map as LeafletMap, Marker } from "leaflet";
import { localDateKey } from "@/lib/operations/day-board";
import type { MapMovement, MapPlace } from "@/lib/operations/route-map";
import { mapPinKey, movementPath, routeProgress } from "@/lib/operations/route-map-places";
import "leaflet/dist/leaflet.css";
import "./route-map-canvas.css";

type Props = {
  movements: MapMovement[];
  present: Map<string, number>;
  at: number;
  selected: string | null;
  highlighted?: MapMovement;
  onSelect: (key: string) => void;
};
type Located = MapPlace & { coords: [number, number] };
type MapEngine = { L: typeof import("leaflet"); map: LeafletMap; routes: FeatureGroup };

const routeColors = { active: "#126155", planned: "#4b6171", anonymous: "#a05213", finished: "#73817b" };

function label(text: string) {
  const el = document.createElement("span");
  el.textContent = text;
  return el;
}

function fitPlaces(engine: MapEngine, points: [number, number][]) {
  engine.map.fitBounds(points, { padding: [36, 36], maxZoom: 12, animate: false });
}

export function RouteMapCanvas({ movements, present, at, selected, onSelect, highlighted }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<MapEngine | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [tilesFailed, setTilesFailed] = useState(false);
  const pins = useRef(new Map<string, { marker: Marker; state: string }>());
  const initialFit = useRef(false);
  const focusedKey = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);

  const day = localDateKey(new Date(at));
  const places = useMemo(() => {
    const found = new Map<string, Located>();
    for (const movement of movements) {
      if (movement.firstDay > day) continue;
      // Una llegada de un día anterior sirve para ubicar la nave al abrir otro día.
      const candidates = movement.lastDay < day
        ? [movement.to] : [movement.from, movement.to, ...movement.stops.map(({ place }) => place)];
      for (const place of candidates) {
        if (place?.coords) found.set(mapPinKey(place), { ...place, coords: place.coords });
      }
    }
    return [...found.values()];
  }, [movements, day]);

  const paths = useMemo(() => movements.filter((movement) => movement.firstDay <= day && movement.lastDay >= day)
    .map((movement) => ({ movement, path: movementPath(movement) })), [movements, day]);
  const previewPoints = useMemo(() => highlighted && movementPath(highlighted).map(point => point.coords), [highlighted]);
  const extent = useMemo(() => [
    ...places.map((place) => place.coords),
    ...paths.flatMap(({ path }) => path.map((point) => point.coords)),
  ], [places, paths]);

  useEffect(() => {
    let disposed = false;
    let map: LeafletMap | undefined;
    let observer: ResizeObserver | undefined;
    void import("leaflet").then((L) => {
      if (disposed || !container.current) return;
      map = L.map(container.current, { scrollWheelZoom: false }).setView([-39.8, -70.4], 7);
      map.createPane("departurePreview").style.zIndex = "450";
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).on("tileerror", () => { if (!disposed) setTilesFailed(true); })
        .on("tileload", () => { if (!disposed) setTilesFailed(false); }).addTo(map);
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => map?.invalidateSize({ pan: false }));
        observer.observe(container.current);
      }
      setEngine({ L, map, routes: L.featureGroup().addTo(map) });
    }).catch(() => { if (!disposed) setMapFailed(true); });
    return () => {
      disposed = true;
      observer?.disconnect();
      map?.remove();
      pins.current.clear();
      initialFit.current = false;
    };
  }, []);

  useEffect(() => {
    if (!engine || !extent.length || initialFit.current) return;
    fitPlaces(engine, extent);
    initialFit.current = true;
  }, [engine, extent]);

  useEffect(() => {
    if (!engine) return;
    const { L, routes } = engine;
    routes.clearLayers();
    const lines = paths.map(({ movement, path }) => {
      const finished = movement.end !== null && at >= movement.end;
      const active = movement.end !== null && !finished && movement.start !== null && at >= movement.start;
      return { movement, path, finished, active };
    }).sort((a, b) => Number(b.finished) - Number(a.finished) || Number(a.active) - Number(b.active));
    for (const { movement, path, finished, active } of lines) {
      if (path.length < 2) continue;
      const anonymous = movement.vehicles.length === 0;
      const color = anonymous ? routeColors.anonymous : finished ? routeColors.finished : active ? routeColors.active : routeColors.planned;
      const name = [movement.title, anonymous ? "Sin nave asignada" : movement.vehicles.map((v) => v.label).join(", ")].join(" · ");
      const line = L.polyline(path.map((p) => p.coords), {
        color, weight: active ? 4.5 : 2.5, opacity: finished ? 0.38 : active ? 1 : 0.75,
        dashArray: finished || active && !anonymous ? undefined : "6 7",
      }).bindTooltip(label(name), { sticky: true }).addTo(routes);
      if (movement.to) line.on("click", () => onSelectRef.current(movement.to!.key));
      if (!active) continue;
      const progress = routeProgress(path, at);
      if (!progress) continue;
      const arrow = document.createElement("span");
      arrow.className = "sd-map-direction";
      arrow.style.transform = `rotate(${progress.angle}deg)`;
      arrow.style.backgroundColor = color;
      L.marker(progress.coords, {
        interactive: false, keyboard: false, zIndexOffset: 100,
        icon: L.divIcon({ html: arrow, className: "sd-map-arrow", iconSize: [22, 22], iconAnchor: [11, 11] }),
      }).addTo(routes);
    }
  }, [engine, paths, at]);

  useEffect(() => {
    if (!engine || !previewPoints?.length) return;
    const { L, map } = engine;
    const preview = L.layerGroup().addTo(map);
    const style = { pane: "departurePreview", interactive: false, className: "rt-route-preview", opacity: 1 };
    if (previewPoints.length > 1) L.polyline(previewPoints, { ...style, weight: 6 }).addTo(preview);
    for (const point of new Map(previewPoints.map(point => [point.join(","), point])).values()) {
      L.circleMarker(point, { ...style, radius: 16, weight: 3, fill: false }).addTo(preview);
    }
    return () => { preview.remove(); };
  }, [engine, previewPoints]);

  useEffect(() => {
    if (!engine) return;
    const { L, map } = engine;
    const keys = new Set(places.map(mapPinKey));
    for (const [key, pin] of pins.current) {
      if (!keys.has(key)) { pin.marker.remove(); pins.current.delete(key); }
    }
    const arrivedWithoutVehicle = new Set(movements.filter((m) =>
      !m.vehicles.length && m.end !== null && m.end <= at
      && (m.stayThrough !== undefined ? at < m.stayThrough : m.lastDay === day)
    ).flatMap((m) => m.to ? [mapPinKey(m.to)] : []));
    for (const place of places) {
      const pinKey = mapPinKey(place);
      const count = present.get(pinKey) ?? 0;
      const anonymous = arrivedWithoutVehicle.has(pinKey);
      const isSelected = place.key === selected;
      const permanent = isSelected || count > 0 || anonymous || places.length <= 4;
      const state = JSON.stringify([place.coords, place.name, count, anonymous, isSelected, permanent]);
      const existing = pins.current.get(pinKey);
      if (existing?.state === state) continue;
      const dot = label(count ? String(count) : "");
      dot.className = "sd-map-dot";
      dot.dataset.present = String(count > 0);
      dot.dataset.anonymous = String(anonymous);
      dot.dataset.selected = String(isSelected);
      const icon = L.divIcon({ html: dot, className: "sd-map-pin", iconSize: [26, 26], iconAnchor: [13, 13] });
      const title = [place.name, count ? `${count} ${count === 1 ? "nave en destino" : "naves en destino"}` : "",
        anonymous ? "Llegada sin nave asignada" : ""].filter(Boolean).join(" · ");
      const marker = existing?.marker ?? L.marker(place.coords, { icon, title })
        .on("click", () => onSelectRef.current(place.key)).addTo(map);
      if (existing) marker.setLatLng(place.coords).setIcon(icon).unbindTooltip();
      const element = marker.getElement();
      if (element) { element.title = title; element.setAttribute("aria-label", title); }
      marker.setZIndexOffset(isSelected ? 400 : count ? 300 : 0);
      marker.bindTooltip(label(place.name), { permanent, direction: "top", offset: [0, -12], className: "sd-map-place-label" });
      pins.current.set(pinKey, { marker, state });
    }
    if (selected !== focusedKey.current) {
      const points = places.filter((place) => place.key === selected).map((place) => place.coords);
      if (points.length && !points.some((point) => map.getBounds().contains(point))) {
        if (points.length === 1) map.panInside(points[0], { padding: [40, 40] });
        else fitPlaces(engine, points);
      }
      focusedKey.current = selected;
    }
  }, [engine, places, present, selected, movements, at, day]);

  return <div className="sd-map-canvas">
    <div className="sd-map-frame">
      <div className="sd-map-surface" ref={container} aria-label="Mapa de recorridos programados" />
      {engine && extent.length > 0 && <button className="sd-map-fit" type="button" onClick={() => fitPlaces(engine, extent)}>Ver todo el mapa</button>}
      {mapFailed || previewPoints?.length === 0 || !extent.length || tilesFailed ? <p className="sd-map-message" role="status">{mapFailed
        ? "No se pudo abrir el mapa. Los recorridos se pueden consultar en el detalle."
        : previewPoints?.length === 0 ? "Esta salida todavía no tiene puntos ubicados en el mapa."
        : !extent.length ? "Sin puntos ubicados para esta vista."
          : "No se pudo cargar el mapa de fondo. Los recorridos siguen visibles."}</p> : null}
    </div>
    <div className="sd-map-legend" aria-label="Referencias del mapa">
      <span><i className="sd-map-legend-plan" />Previsto</span>
      <span><i className="sd-map-legend-active" />En viaje</span>
      <span><i className="sd-map-legend-anon" />Sin nave asignada</span>
      <span><i className="sd-map-legend-parked" />Naves en destino</span>
    </div>
  </div>;
}
