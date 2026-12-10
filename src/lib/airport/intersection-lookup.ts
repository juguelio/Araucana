import { z } from "zod";
import { ApiError } from "@/lib/api/responses";
import osm from "./data/sma-osm-intersections.json";
import lines from "./data/sma-street-lines.json";
import { distanciaMetros } from "./paihuen";
import type { PickupPoint } from "./pickup-zone";
import { airportSearchLocality, intersectionStreets, normalizePlaceText } from "./place-search-area";
import { streetKey } from "./street-reference";

type Junction = { point: PickupPoint; source: "georef" | "osm"; coordinateSourceUrl?: string; detail?: string };
export type AirportIntersection = Junction & { label: string; detail?: string };

const street = z.string().trim().regex(/[\p{L}\p{N}]/u);
const intersection = z.tuple([street.min(2), street.or(z.literal(""))]);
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

// Nombres equivalentes de las dos cartografías del casco urbano. Conservar el nombre
// original para mostrarlo y para que siga funcionando la búsqueda por apellido.
const variants = new Map([
  ["cap adolfo drury", "cap drury"], ["jose florentino calderon", "jose calderon"],
  ["tte gral roca", "gral roca"], ["bernardino rivadavia", "rivadavia"],
  ["manuel belgrano", "belgrano"], ["intendente leopoldo rodriguez", "leopoldo rodriguez"],
  ["brigadier gral juan manuel de rosas", "brigadier juan manuel de rosas"],
  ["presidente arturo umberto illia", "arturo illia"], ["senador elias sapag", "elias canaan sapag"],
  ["federico graeff", "federico graef"], ["av koessler", "av rodolfo koessler"],
  ["miguel a camino", "av miguel andres camino costanera"]
]);

function intersectionKey(name: string) {
  return streetKey(name).replace(/^calle (?=[a-z])/, "")
    .replace(/^avda /, "av ")
    .replace(/^(?:alte|almte) /, "almirante ")
    .replace(/\bcurruhinca\b/, "curruhuinca")
    .replace(/^(?:pto|perito(?: f(?:rancisco)?(?: p(?:ascasio)?)?)?|p) moreno$/, "perito moreno")
    .replace(/^(?:rn|r n|ruta nac) *(\d+)$/, "ruta nacional $1")
    .replace(/^(?:rp|r p|ruta pcial) *(\d+)$/, "ruta provincial $1")
    .replace(/^ruta 48$/, "ruta provincial 48")
    .replace(/^ruta 40$/, "ruta nacional 40")
    .replace(/^tres de caballeria$/, "3 de caballeria")
    .replace(/\b(?:rhode|rodhe)$/, "rohde")
    .replace(/\bfrey$/, "frei");
}

function indexLocalStreets() {
  // Cada fuente prueba el cruce por separado: extremo de cuadra en GeoRef o ID de nodo en OSM.
  const streets = new Map<string, Map<string, Junction>>();
  function add(name: string, key: string, junction: Junction) {
    const nodes = streets.get(name) ?? new Map<string, Junction>();
    nodes.set(key, junction);
    streets.set(name, nodes);
  }
  for (const [name, blocks] of Object.entries(lines.roads)) {
    for (const block of blocks) {
      for (const offset of [0, block.length - 2]) {
        const point: PickupPoint = [block[offset], block[offset + 1]];
        add(name, point.join(","), { point, source: "georef" });
      }
    }
  }
  for (const { id, point: [lat, lng], streets: names, restrictedStreets } of osm.nodes) {
    const junction: Junction = {
      point: [lat, lng], source: "osm", coordinateSourceUrl: `https://www.openstreetmap.org/node/${id}`
    };
    for (const name of names) add(name, `osm:${id}`, { ...junction,
      ...(restrictedStreets?.includes(name) ? { detail: "Acceso privado. Confirmá el ingreso." } : {}) });
  }
  return Array.from(streets, ([name, nodes]) => {
    const key = intersectionKey(name);
    const group = variants.get(key) ?? key;
    const words = [...new Set([key, group])].map(value => value.split(" "));
    return { name, words, group, nodes };
  });
}

const localStreets = indexLocalStreets();

function matchingLocalStreets(street: string, partial = false) {
  if (!street) return localStreets;
  const key = intersectionKey(street);
  const words = (variants.get(key) ?? key).split(" ");
  return localStreets.filter(candidate => candidate.words.some(official => {
    // Una calle completa puede escribirse por apellido. Al tipear la segunda,
    // «Bel» coincide con «Manuel Belgrano» y «Los R» con «Los Robles».
    const end = official.length - words.length;
    for (let start = partial ? 0 : end; start >= 0 && start <= end; start++) {
      if (words.every((word, i) => {
        const prefix = i === words.length - 1 ? partial : word.length === 1;
        return prefix ? official[start + i].startsWith(word) : official[start + i] === word;
      })) return true;
    }
    return false;
  }));
}

function localIntersections(first: string, second: string, downtown: boolean, partial = false): AirportIntersection[] {
  const pairs = new Map<string, AirportIntersection[]>();
  const secondStreets = matchingLocalStreets(second, partial);
  for (const firstStreet of matchingLocalStreets(first)) {
    for (const secondStreet of secondStreets) {
      if (firstStreet === secondStreet) continue;
      for (const [key, junction] of firstStreet.nodes) {
        if (!secondStreet.nodes.has(key)) continue;
        if (downtown && !inDowntown(junction.point)) continue;
        // En una bocacalle de tres calles hay dos opciones distintas para la primera.
        const pair = `${firstStreet.group}|${secondStreet.group}`;
        const matches = pairs.get(pair) ?? [];
        const detail = junction.detail ?? secondStreet.nodes.get(key)?.detail;
        matches.push({ ...junction, ...(detail ? { detail } : {}), label: `${firstStreet.name} y ${secondStreet.name}, ${airportSearchLocality}` });
        pairs.set(pair, matches);
      }
    }
  }
  if (second && !partial) return [...pairs.values()].flatMap(pair => distinguishCorners(mergeIntersections(pair)));
  // Al recorrer una calle, agrupar los ramales de una misma bocacalle (hasta
  // 16 m en la RP 48). El nombre completo permite elegir cada nodo original.
  const matches = [...pairs.values()].flatMap(pair => {
    const options: AirportIntersection[] = [];
    for (const match of mergeIntersections(pair)) {
      if (!options.some(other => distanciaMetros(match.point, other.point) <= 16)) options.push(match);
    }
    return distinguishCorners(options);
  });
  return matches.sort((a, b) => a.label.localeCompare(b.label, "es"));
}

// Si dos calles vuelven a encontrarse, distinguir las opciones sin modificar
// la dirección que recibe el chofer ni el punto que se marca en el mapa.
function distinguishCorners(matches: AirportIntersection[]) {
  if (matches.length < 2 || !matches.every(m => m.label === matches[0].label)) return matches;
  const latitudes = matches.map(m => m.point[0]);
  const longitudes = matches.map(m => m.point[1]);
  const northSouth = Math.max(...latitudes) - Math.min(...latitudes);
  const eastWest = (Math.max(...longitudes) - Math.min(...longitudes)) * Math.cos(latitudes[0] * Math.PI / 180);
  const axis = eastWest > northSouth ? 1 : 0;
  const ordered = [...matches].sort((a, b) => a.point[axis] - b.point[axis]);
  return matches.map(match => {
    const index = ordered.indexOf(match);
    const detail = index === 0 ? (axis ? "Cruce más al oeste" : "Cruce más al sur")
      : index === ordered.length - 1 ? (axis ? "Cruce más al este" : "Cruce más al norte")
      : `Cruce ${index + 1} desde el ${axis ? "oeste" : "sur"}`;
    return { ...match, detail };
  });
}

// Casco urbano amplio, desde la costanera hasta el acceso por la RP 48. Sólo
// desambigua «Centro» de otros barrios, sin modificar la cobertura del traslado.
function inDowntown([lat, lng]: PickupPoint) {
  return lat >= -40.165 && lat <= -40.145 && lng >= -71.365 && lng <= -71.333;
}

// La tolerancia sólo se aplica entre fuentes que ya confirmaron ambas calles.
// Se emparejan uno a uno para conservar los cruces repetidos de una misma fuente.
const maxOffsetMeters = 25;
function mergeIntersections(matches: AirportIntersection[]) {
  const official = matches.filter(match => match.source === "georef");
  const additional = matches.filter(match => match.source === "osm");
  for (const { point } of official) {
    let closest = -1;
    let distance = maxOffsetMeters;
    for (const [i, candidate] of additional.entries()) {
      const meters = distanciaMetros(point, candidate.point);
      if (meters < distance) {
        closest = i;
        distance = meters;
      }
    }
    if (closest !== -1) additional.splice(closest, 1);
  }
  return [...official, ...additional];
}

export async function lookupAirportIntersection(address: string, requestSignal?: AbortSignal): Promise<AirportIntersection[]> {
  const [, area, city] = address.split(",", 3).map(part => part.trim());
  const downtown = normalizePlaceText(area ?? "") === "centro";
  const context = downtown ? city : area;
  const locality = !context || normalizePlaceText(context) === "sma" ? airportSearchLocality : context;
  const streets = intersection.safeParse(intersectionStreets(address));
  if (!streets.success) {
    throw new ApiError("INVALID_INTERSECTION", "Ingresá dos calles, por ejemplo Av. San Martín y Belgrano.", 400);
  }
  if (requestSignal?.aborted) return [];
  if (normalizePlaceText(locality) === normalizePlaceText(airportSearchLocality)) {
    const local = localIntersections(...streets.data, downtown);
    if (local.length) return local;
    const completions = localIntersections(...streets.data, downtown, true);
    if (completions.length || downtown) return completions;
  }
  if (streets.data[1].length < 2) return [];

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
        matches.set(`${lat},${lon}`, { point: [lat, lon], label: result.nomenclatura, source: "georef" });
      }
    }
    return [...matches.values()];
  } catch {
    throw new ApiError("INTERSECTION_LOOKUP_UNAVAILABLE", "No pudimos buscar la esquina. Podés marcar el punto en el mapa.", 503);
  }
}
