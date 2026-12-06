import ranges from "./data/sma-address-ranges.json";
import { airportSearchLocality, normalizePlaceText } from "./place-search-area";
import { streetKey } from "./street-reference";
import type { PickupPoint } from "./pickup-zone";
import type { AirportPlaceSuggestion } from "./place-suggestions";

const streets = Object.entries(ranges.streets);
const sameCity = normalizePlaceText(airportSearchLocality);

function atFraction(points: number[][], fraction: number): PickupPoint {
  const lengths = points.slice(1).map(([lat, lon], i) =>
    Math.hypot((lat - points[i][0]) * 111200, (lon - points[i][1]) * 85000));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * fraction;
  for (const [i, length] of lengths.entries()) {
    if (remaining <= length && length > 0) {
      const [lat, lon] = points[i];
      return [lat + (points[i + 1][0] - lat) * remaining / length, lon + (points[i + 1][1] - lon) * remaining / length];
    }
    remaining -= length;
  }
  const [lat, lon] = points[points.length - 1];
  return [lat, lon];
}

/** Una altura sólo se interpola entre extremos numerados del trazado de esa calle. */
export function numberedStreetReference(street: string, number: string, city: string): AirportPlaceSuggestion | null {
  if (normalizePlaceText(city) !== sameCity || !/^\d{1,5}$/.test(number)) return null;
  const key = streetKey(street);
  // El apellido abreviado sólo identifica Elordi. Por ejemplo, «Koessler» sola es ambigua.
  const name = key === "elordi" ? "eduardo elordi" : key;
  const entry = streets.find(([official]) => streetKey(official) === name);
  if (!entry) return null;
  const height = Number(number);
  const spanning = entry[1].filter(range => range.first <= height && height <= range.last);
  const side = height % 2 ? "odd" : "even";
  const matching = spanning.filter(range => range.side === side || range.side === "all");
  // Con sólo la vereda opuesta se sabe la cuadra, pero hay que confirmar la entrada.
  const candidates = matching.length ? matching : spanning.filter(range => range.last - range.first <= 100);
  if (candidates.length !== 1) return null;
  const [range] = candidates;
  return {
    label: `${entry[0]} ${number}, ${airportSearchLocality}`,
    point: atFraction(range.points, (height - range.first) / (range.last - range.first)),
    approximate: true, precision: "interpolated", source: "osm",
    coordinateSourceUrl: `https://www.openstreetmap.org/way/${range.way}`
  };
}
