import { claveDeLugar } from "./place-names";
import { lugarDeTerminal } from "./terminals";
import { fareStopName } from "./segment-fares";
import type { PickupPoint } from "@/lib/airport/pickup-zone";

/** Parada de la ruta tal como la guarda el editor (`stops` es JSON). */
export type RouteSheetStop = {
  name: string;
  minutes: number | null;
  /** Coordenadas opcionales: hoy el editor no las guarda, pero si están se usa el recorrido. */
  latitude: number | null;
  longitude: number | null;
};

/** `stops` es JSON libre: se normaliza sin inventar paradas ni coordenadas. */
export function normalizeRouteSheetStops(stops: unknown): RouteSheetStop[] {
  if (!Array.isArray(stops)) return [];

  return stops
    .map((stop) => {
      if (!stop || typeof stop !== "object") return null;
      const record = stop as Record<string, unknown>;
      const name = typeof record.name === "string" ? record.name.trim() : "";
      if (!name) return null;
      const minutes = typeof record.minutes === "number" && Number.isFinite(record.minutes) ? record.minutes : null;
      const latitude = typeof record.latitude === "number" && Number.isFinite(record.latitude) ? record.latitude : null;
      const longitude = typeof record.longitude === "number" && Number.isFinite(record.longitude) ? record.longitude : null;
      return { name, minutes, latitude, longitude };
    })
    .filter((stop): stop is RouteSheetStop => Boolean(stop));
}

export function configuredStopPoints(routes: { stops?: unknown }[]) {
  const points: Record<string, PickupPoint> = Object.create(null);
  for (const route of routes) {
    for (const { name, latitude, longitude } of normalizeRouteSheetStops(route.stops)) {
      if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;
      const key = claveDeLugar(fareStopName(name));
      points[key] ??= [latitude, longitude];
    }
  }
  return points;
}

// Referencias de las paradas del tarifario de Siete Lagos. Cruces, accesos y terminales de
// OpenStreetMap (OpenFreeMap, 2026-11-22). Las coordenadas cargadas en la ruta tienen prioridad.
const regionalStops = new Map<string, PickupPoint>([
  ["san martin de los andes", [-40.16062, -71.35754]],
  ["villa la angostura", [-40.76157, -71.64747]],
  ["acceso chapelco", [-40.21935, -71.36370]],
  ["rio hermoso", [-40.31613, -71.38158]],
  ["acceso lago hermoso", [-40.37005, -71.45731]],
  ["falkner", [-40.43917, -71.53464]],
  ["acceso pichi traful", [-40.47816, -71.62911]],
  ["el portezuelo", [-40.60856, -71.64524]],
  ["puerto arrayanes", [-40.61514, -71.54735]],
  ["espejo chico - ruca malen", [-40.60397, -71.70662]],
  ["lago espejo", [-40.68627, -71.69197]]
]);

export function routeStopPoint(name: string, configured?: Record<string, PickupPoint>) {
  const key = claveDeLugar(fareStopName(name));
  return configured?.[key] ?? regionalStops.get(key);
}


export function routeStopMapUrl(name: string, stops?: unknown) {
  const point = routeStopPoint(name, configuredStopPoints([{ stops }]));
  const query = point ? point.join(",") : lugarDeTerminal(name);
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query })}`;
}
