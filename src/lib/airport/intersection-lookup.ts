import { z } from "zod";
import { ApiError } from "@/lib/api/responses";
import lines from "./data/sma-street-lines.json";
import type { PickupPoint } from "./pickup-zone";
import { airportSearchLocality, intersectionStreets, normalizePlaceText } from "./place-search-area";
import { streetKey } from "./street-reference";

export type AirportIntersection = { point: PickupPoint; label: string };

const street = z.string().trim().min(2).regex(/[\p{L}\p{N}]/u);
const results = z.object({
  direcciones: z.array(z.object({
    nomenclatura: z.string(),
    calle_cruce_1: z.object({ id: z.string().nullable() }),
    ubicacion: z.object({
      lat: z.number().min(-90).max(90).nullable(),
      lon: z.number().min(-180).max(180).nullable()
    })
  }))
});

// Dos cuadras del callejero de GeoRef forman una esquina si comparten un extremo.
const localStreets = Object.entries(lines.roads).map(([name, blocks]) => {
  const endpoints = new Map<string, PickupPoint>();
  for (const block of blocks) {
    for (const offset of [0, block.length - 2]) {
      const point: PickupPoint = [block[offset], block[offset + 1]];
      endpoints.set(point.join(","), point);
    }
  }
  return { name, words: streetKey(name).split(" "), endpoints };
});

function matchingLocalStreets(street: string) {
  const words = streetKey(street).replace(/^calle (?=[a-z])/, "").split(" ");
  // «P. Moreno» identifica Perito Moreno, «Moreno» puede identificar varias calles.
  return localStreets.filter(({ words: official }) => {
    const offset = official.length - words.length;
    return offset >= 0 && words.every((word, i) => word === official[offset + i]
      || (i < words.length - 1 && word.length === 1 && official[offset + i].startsWith(word)));
  });
}

function localIntersections(first: string, second: string): AirportIntersection[] {
  const matches = new Map<string, AirportIntersection>();
  const secondStreets = matchingLocalStreets(second);
  for (const firstStreet of matchingLocalStreets(first)) {
    for (const secondStreet of secondStreets) {
      if (firstStreet === secondStreet) continue;
      for (const [key, point] of firstStreet.endpoints) {
        if (secondStreet.endpoints.has(key)) {
          matches.set(key, { point, label: `${firstStreet.name} y ${secondStreet.name}, ${airportSearchLocality}` });
        }
      }
    }
  }
  return [...matches.values()];
}

export async function lookupAirportIntersection(address: string, requestSignal?: AbortSignal): Promise<AirportIntersection[]> {
  const [, context] = address.split(",", 2).map((part) => part.trim());
  const locality = !context || normalizePlaceText(context) === "sma" ? airportSearchLocality : context;
  const streets = z.tuple([street, street]).safeParse(intersectionStreets(address));
  if (!streets.success) {
    throw new ApiError("INVALID_INTERSECTION", "Ingresá dos calles, por ejemplo Av. San Martín y Belgrano.", 400);
  }
  if (requestSignal?.aborted) return [];
  if (normalizePlaceText(locality) === normalizePlaceText(airportSearchLocality)) {
    const local = localIntersections(...streets.data);
    if (local.length) return local;
  }

  const url = new URL("https://apis.datos.gob.ar/georef/api/v2.0/direcciones");
  url.search = new URLSearchParams({
    direccion: streets.data.join(" y "),
    provincia: "58",
    localidad_censal: locality,
    max: "10"
  }).toString();

  try {
    const timeout = AbortSignal.timeout(6000);
    const signal = requestSignal ? AbortSignal.any([requestSignal, timeout]) : timeout;
    const response = await fetch(url, { cache: "no-store", signal });
    if (!response.ok) throw new Error("GeoRef unavailable");
    const data = results.parse(await response.json());
    const matches = new Map<string, AirportIntersection>();

    for (const result of data.direcciones) {
      const { lat, lon } = result.ubicacion;
      if (result.calle_cruce_1.id && lat !== null && lon !== null) {
        matches.set(`${lat},${lon}`, { point: [lat, lon], label: result.nomenclatura });
      }
    }
    return [...matches.values()];
  } catch {
    throw new ApiError("INTERSECTION_LOOKUP_UNAVAILABLE", "No pudimos buscar la esquina. Podés marcar el punto en el mapa.", 503);
  }
}
