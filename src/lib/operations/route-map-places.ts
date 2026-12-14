import { normalizePlaceText } from "@/lib/airport/place-search-area";
import { AEROPUERTO_CHAPELCO } from "@/lib/airport/route-order";
import { distanceMeters } from "@/lib/driver/location";
import type { MapMovement, MapPlace } from "./route-map";

type Coordinates = [number, number];
type MapReference = [name: string, coords: Coordinates, aliases?: string[]];

// Referencias de localidad o paraje para los servicios terrestres. El punto propio
// de una orden tiene prioridad sobre la referencia. Las coincidencias son completas:
// una dirección que mencione una provincia o ciudad no se convierte en su centro.
// Referencias regionales: https://www.argentina.gob.ar/normativa/274618_res3687-2_pdf/archivo
// Neuquén capital: https://ungegn.un.org/dashboard/cities/details?id=3058
const references: MapReference[] = [
  ["San Martín de los Andes", [-40.1579, -71.3534], ["SMA", "San Martín", "S. M. Andes", "San Martín de los Andes (SMA)", "Terminal SMA", "Terminal de Ómnibus de San Martín de los Andes"]],
  ["Neuquén", [-38.95, -68.067], ["NQN", "Neuquén capital", "Ciudad de Neuquén", "Neuquén (NQN)"]],
  ["Villa Traful", [-40.652, -71.407], ["Traful"]],
  ["Villa La Angostura", [-40.763, -71.645], ["VLA", "Villa Angostura"]],
  ["Junín de los Andes", [-39.949, -71.07], ["Junín de los Andes (JDA)"]],
  // Casco urbano: https://piedradelaguila.neuquen.gov.ar/nosotros/
  ["Piedra del Águila", [-40.05, -70.07778]],
  // Referencias distintas del dique y del mirador turístico (OpenStreetMap).
  // https://www.openstreetmap.org/way/213192859 y https://www.openstreetmap.org/node/13322995355
  ["Represa Piedra del Águila", [-40.19022, -69.99187], ["Represa de Piedra del Águila", "La represa", "Represea", "La represea", "Dique Piedra del Águila"]],
  ["Mirador de la represa de Piedra del Águila", [-40.17659, -69.98693], ["Mirador Hidroeléctrica Piedra del Águila", "Mirador Hidroeléctrica PDA"]],
  ["San Carlos de Bariloche", [-41.137, -71.299], ["Bariloche"]],
  ["El Bolsón", [-41.98, -71.534]],
  ["Lago Puelo", [-42.067, -71.598]],
  ["El Hoyo", [-42.068, -71.521]],
  ["Hua Hum", [-40.1135, -71.6634]],
  ["Yuco", [-40.1672, -71.5258]],
  ["Acceso Catritre", [-40.1754, -71.3952], ["Catritre", "Catrite"]],
  ["Cerro Chapelco", [-40.1994, -71.3277], ["Base Cerro Chapelco", "Base del Cerro Chapelco"]],
  ["Aeropuerto Chapelco", [AEROPUERTO_CHAPELCO.latitude, AEROPUERTO_CHAPELCO.longitude],
    ["CPC", "C.P.C.", "SAZY", "Aeropuerto CPC", "Chapelco CPC", "Aviador Carlos Campos",
      "Aeropuerto Carlos Campos", "Aeropuerto de Junín de los Andes", "Aeropuerto de Chapelco", "Aeropuerto Aviador Carlos Campos", "Aeropuerto Chapelco (CPC)", "Aeropuerto de San Martín de los Andes"]],
  ["Aeropuerto de Neuquén", [-38.9489, -68.1558], ["Aeropuerto NQN", "Aeropuerto Neuquén", "Aeropuerto Presidente Perón"]],
  ["Aeropuerto de Bariloche", [-41.15, -71.1667], ["Aeropuerto Bariloche", "Aeropuerto BRC"]],
  ["Temuco", [-38.74, -72.59]],
  ["Puerto Montt", [-41.47, -72.94]],
  ["Santiago de Chile", [-33.45, -70.67], ["Santiago, Chile"]],
];

type LocatedPlace = MapPlace & { coords: Coordinates };
export const regionalBases = references.map(([name, coords]) => ({ name, coords }));
const byName = new Map<string, LocatedPlace>();
for (const [name, coords, aliases = []] of references) {
  const place = { key: normalizePlaceText(name), name, coords };
  for (const label of [name, ...aliases]) byName.set(normalizePlaceText(label), place);
}

export function suggestRouteMapPlaces(query: string): LocatedPlace[] {
  const term = normalizePlaceText(query);
  if (term.length < 3) return [];
  const matches = new Set<LocatedPlace>();
  const exact = byName.get(term);
  if (exact) matches.add(exact);
  for (const [label, place] of byName) {
    if (label.startsWith(term) || label.includes(` ${term}`)) matches.add(place);
  }
  return [...matches];
}

export function resolveMapPlace(name: string, coords?: Coordinates | null): MapPlace | null {
  const label = name.trim();
  if (!label) return null;
  const normalized = normalizePlaceText(label);
  const reference = byName.get(normalized);
  const point = coords && Number.isFinite(coords[0]) && Math.abs(coords[0]) <= 90
    && Number.isFinite(coords[1]) && Math.abs(coords[1]) <= 180 ? coords : null;
  if (reference) return point ? { ...reference, coords: point } : reference;
  // Dos retiros llamados «Hotel» en distintas ciudades pueden tener puntos propios.
  const key = normalized || label;
  return { key: point ? `${key}@${point.join(",")}` : key, name: label, coords: point };
}

type PathVertex = { coords: Coordinates; at: number | null };

// El panel agrupa por localidad, pero cada dirección dentro de ella tiene su propio pin.
export function mapPinKey(place: MapPlace) {
  return JSON.stringify([place.key, place.coords]);
}

export function movementPath(movement: Pick<MapMovement, "from" | "stops" | "to" | "start" | "end">): PathVertex[] {
  const points = [{ place: movement.from, at: movement.start }, ...movement.stops, { place: movement.to, at: movement.end }];
  return points.flatMap(({ place, at }) => place?.coords ? [{ coords: place.coords, at }] : []);
}

/** Interpola sólo entre dos horarios conocidos. Las paradas intermedias sin hora
 * conservan su orden; el avance entre ellas es proporcional a la longitud dibujada. */
export function routeProgress(path: PathVertex[], at: number) {
  let previous = -1;
  let next = -1;
  for (let i = 0; i < path.length; i++) {
    const time = path[i].at;
    if (time === null) continue;
    if (time > at) { next = i; break; }
    previous = i;
  }
  if (previous < 0 || next < 0) return null;
  const segment = path.slice(previous, next + 1);
  const distances = segment.slice(1).map(({ coords }, i) => {
    const from = segment[i].coords;
    return distanceMeters({ latitude: from[0], longitude: from[1] }, { latitude: coords[0], longitude: coords[1] });
  });
  const fraction = (at - path[previous].at!) / (path[next].at! - path[previous].at!);
  const total = distances.reduce((sum, distance) => sum + distance, 0);
  let remaining = total * fraction;
  for (const [i, distance] of distances.entries()) {
    if (distance > 0 && remaining <= distance) {
      const from = segment[i].coords;
      const to = segment[i + 1].coords;
      const ratio = remaining / distance;
      const coords: Coordinates = [from[0] + (to[0] - from[0]) * ratio, from[1] + (to[1] - from[1]) * ratio];
      // Dirección en el mapa Mercator, con el norte hacia arriba.
      const dx = (to[1] - from[1]) * Math.cos(coords[0] * Math.PI / 180);
      const angle = Math.atan2(dx, to[0] - from[0]) * 180 / Math.PI;
      return { coords, angle };
    }
    remaining -= distance;
  }
  return null;
}
