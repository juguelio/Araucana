import places from "./data/sma-places.json";
import lines from "./data/sma-street-lines.json";
import { numberedStreetReference } from "./numbered-street";
import { localStreetReference, streetKey } from "./street-reference";
import { airportSearchLocality, isIntersectionQuery, normalizePlaceText, splitPlaceQuery, splitStreetAddress } from "./place-search-area";
import type { AirportPlaceSuggestion } from "./place-suggestions";
import type { PickupPoint } from "./pickup-zone";

const aliases: Record<string, string> = {
  "p moreno": "perito moreno", "pto moreno": "perito moreno", "elordi": "eduardo elordi",
  "cap adolfo drury": "cap drury", "jose florentino calderon": "jose calderon",
  "bernadino rivadavia": "rivadavia", "bernardino rivadavia": "rivadavia",
  "manuel belgrano": "belgrano", "av koessler": "av rodolfo koessler",
  "berta koessler": "bertha koessler",
  "luis ernesto nunez": "dr ernesto luis nunez", "doctor ernesto luis nunez": "dr ernesto luis nunez"
};
export function localStreetKey(name: string) {
  const key = streetKey(name).replace(/^(?:rn|ruta nac)\s*(\d+)$/, "ruta nacional $1")
    .replace(/^(?:rp|ruta pcial)\s*(\d+)$/, "ruta provincial $1");
  return aliases[key] ?? key;
}
const localityKey = normalizePlaceText(airportSearchLocality);
export function isLocalPlaceQuery(query: string) {
  const { context } = splitPlaceQuery(query);
  const key = normalizePlaceText(context);
  return !key || key === "sma" || key === "centro" || key.includes(localityKey);
}
const streets = new Map<string, { name: string; point: PickupPoint; source: "osm" | "georef" }>();
for (const [name, blocks] of Object.entries(lines.roads)) {
  const block = blocks[Math.floor(blocks.length / 2)];
  if (block) streets.set(localStreetKey(name), { name, point: [block[0], block[1]], source: "georef" });
}
for (const [name, blocks] of Object.entries(places.streets)) {
  const key = localStreetKey(name);
  const block = blocks[Math.floor(blocks.length / 2)];
  if (block && !streets.has(key)) streets.set(key, { name, point: [block[0], block[1]], source: "osm" });
}
const indexed = [...streets].map(([key, entry]) => ({ ...entry, key, words: key.split(" ") }));
export const localStreetCount = indexed.length;

function matchesStreet(query: string, partial: boolean) {
  const key = localStreetKey(query);
  const exact = indexed.filter(street => street.key === key);
  if (!partial && exact.length) return exact;
  const words = key.split(" ").filter(Boolean);
  if (!words.length) return [];
  return indexed.filter(street => words.every(word => street.words.some(part => partial ? part.startsWith(word) : part === word)));
}

export function localStreetOptions(query: string) {
  if (query.trim().length < 2 || !isLocalPlaceQuery(query)) return [];
  const { name } = splitPlaceQuery(query);
  return matchesStreet(name, true).sort((a, b) => Number(b.key === localStreetKey(name)) - Number(a.key === localStreetKey(name)) || a.name.localeCompare(b.name, "es"))
    .map(street => ({ name: street.name, category: /^(av|avenida)\b/i.test(street.name) ? "Avenida" : /^ruta\b/i.test(street.name) ? "Ruta" : /^pje|^pasaje/i.test(street.name) ? "Pasaje" : "Calle", locality: airportSearchLocality }));
}

/** Devuelve sólo puertas relevadas y referencias identificadas como aproximadas. */
export function suggestLocalPlaces(query: string): AirportPlaceSuggestion[] {
  if (query.trim().length < 3 || !isLocalPlaceQuery(query) || isIntersectionQuery(query)) return [];
  const { name } = splitPlaceQuery(query);
  const address = splitStreetAddress(name);
  if (address) {
    const candidates = matchesStreet(address.street, false);
    const keys = new Set([localStreetKey(address.street), ...candidates.map(street => street.key)]);
    const doors = places.addresses.filter(entry => keys.has(localStreetKey(entry.street)) && entry.number === address.number);
    if (doors.length) return doors.map(door => ({
      label: `${door.street} ${door.number}, ${airportSearchLocality}`, point: door.point as PickupPoint,
      source: "osm", approximate: door.approximate, precision: door.approximate ? "interpolated" : "exact",
      detail: door.approximate ? "Edificio registrado. Confirmá la entrada en el mapa." : undefined,
      coordinateSourceUrl: `https://www.openstreetmap.org/${door.id}`
    }));
    if (!candidates.length) return [];
    return candidates.map(street => {
      const numbered = numberedStreetReference(street.name, address.number, airportSearchLocality);
      if (numbered) return numbered;
      const reference = localStreetReference(street.name, address.number, airportSearchLocality);
      return reference ?? {
        label: `${street.name} ${address.number}, ${airportSearchLocality}`, point: street.point,
        source: street.source, approximate: true, precision: "street",
        detail: "Calle registrada. Altura sin verificar, ajustá el punto en el mapa."
      };
    });
  }
  const streetResults: AirportPlaceSuggestion[] = matchesStreet(name, true).slice(0, 20).map(street => ({
    label: `${street.name}, ${airportSearchLocality}`, point: street.point, source: street.source,
    approximate: true, precision: "street", detail: "Elegí la calle y agregá la altura o marcá la entrada."
  }));
  const words = normalizePlaceText(name).replace(/^barrio /, "").split(" ").filter(Boolean);
  const named: AirportPlaceSuggestion[] = places.places.filter(place => {
    const terms = normalizePlaceText(place.name).split(" ");
    return words.every(word => terms.some(term => term.startsWith(word)));
  }).sort((a, b) => Number(normalizePlaceText(b.name) === normalizePlaceText(name)) - Number(normalizePlaceText(a.name) === normalizePlaceText(name)))
    .slice(0, 15).map(place => ({
      label: `${place.name}, ${[place.address, airportSearchLocality].filter(Boolean).join(", ")}`,
      point: place.point as PickupPoint, source: "osm", approximate: place.approximate,
      precision: place.category === "neighbourhood" ? "street" : place.approximate ? "interpolated" : "exact",
      detail: place.category === "neighbourhood" ? "Referencia de barrio. Marcá la entrada en el mapa." : undefined,
      coordinateSourceUrl: `https://www.openstreetmap.org/${place.id}`
    }));
  return [...named, ...streetResults];
}
