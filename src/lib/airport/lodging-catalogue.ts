import { getVerifiedLodgingLocation } from "./lodging-locations";
import catalogue from "./data/sma-lodgings.json";
import complementary from "./data/sma-lodgings-complementary.json";
import imported from "./data/sma-lodgings-imported.json";
import fishing from "./data/sma-fishing-lodgings.json";
import additional from "./data/sma-lodgings-additional.json";
import { airportSearchLocality, intersectionStreets, isIntersectionQuery, normalizePlaceText, splitPlaceQuery } from "./place-search-area";
import type { AirportPlaceSuggestion } from "./place-suggestions";

export const municipalLodgings = catalogue.lodgings;
export const municipalLodgingsSource = catalogue.sourceUrl;

/**
 * Fichas verificadas fuera del listado municipal: fichas municipales que el listado no muestra
 * («sma-N») y alojamientos habilitados sólo por la provincia («nqn-…»). Si el padrón vuelve a listar
 * una ficha municipal, manda el padrón y la complementaria se descarta para no duplicarla.
 */
export function unlistedLodgings<T extends { municipalId: string | null }>(entries: T[], listedIds: Set<string>) {
  return entries.filter((entry) => !entry.municipalId || !listedIds.has(entry.municipalId));
}
const municipalIds = new Set(municipalLodgings.map(({ id }) => id));
export const complementaryLodgings = unlistedLodgings(complementary.lodgings, municipalIds);
export const catalogueLodgings: CatalogueLodging[] = [
  ...municipalLodgings, ...complementaryLodgings, ...complementary.establishments,
  ...complementary.previouslyListed.filter(({ id }) => !municipalIds.has(id)), ...imported.lodgings, ...fishing.lodgings, ...additional.lodgings
];
export type CatalogueLodging = { id: string; name: string; type: string; zone: string; address: string; sourceUrl: string; point?: number[] | null; coordinateSourceUrl?: string; source?: "directory"; notice?: string };

export function municipalLodgingSuggestion(lodging: CatalogueLodging): AirportPlaceSuggestion {
  const location = getVerifiedLodgingLocation(lodging);
  const label = `${lodgingDisplayName(lodging)}, ${[lodging.address, lodging.zone, lodging.type].filter(Boolean).join(" · ")}`;
  if (location) {
    const source = lodging.source ?? (lodging.id.startsWith("local-") ? "establishment" : "municipal");
    const detail = source === "directory" || source === "establishment"
      ? location.locationMatch === "address"
        ? "Referencia del domicilio. Confirmá la entrada en el mapa."
        : "Ubicación del alojamiento. Confirmá la entrada en el mapa."
      : lodging.notice;
    return { label, lodgingId: lodging.id, source, point: location.point, approximate: true,
      precision: location.precision, locationMatch: location.locationMatch, coordinateSourceUrl: location.sourceUrl,
      ...(detail ? { detail } : {}) };
  }
  if (lodging.source === "directory") {
    return { label, lodgingId: lodging.id, source: "directory", point: lodging.point as [number, number] ?? null,
      approximate: true, precision: lodging.point ? "interpolated" : "none", locationMatch: "establishment",
      detail: lodging.notice ?? (lodging.point ? "Referencia de alojamiento. Confirmá la entrada en el mapa." : "Confirmá la entrada en el mapa."),
      coordinateSourceUrl: lodging.sourceUrl };
  }
  if (fishing.lodgings.some(entry => entry.id === lodging.id)) {
    return { label, lodgingId: lodging.id, source: "establishment", point: lodging.point as [number, number] ?? null,
      approximate: true, precision: lodging.point ? "interpolated" : "none", locationMatch: "establishment",
      detail: lodging.point ? "Referencia del establecimiento. Confirmá la entrada." : "Lodge verificado. Marcá la entrada en el mapa.",
      coordinateSourceUrl: lodging.coordinateSourceUrl ?? lodging.sourceUrl };
  }
  if (lodging.id.startsWith("osm-") && lodging.point) {
    const [lat, lng] = lodging.point;
    return { label, lodgingId: lodging.id, source: "osm", point: [lat, lng], approximate: true,
      precision: "interpolated", locationMatch: "establishment", coordinateSourceUrl: lodging.sourceUrl };
  }
  return {
    label,
    lodgingId: lodging.id, source: lodging.id.startsWith("local-") ? "establishment" : "municipal", point: null, approximate: true,
    ...(lodging.notice ? { detail: lodging.notice } : {}),
    precision: "none"
  };
}

/**
 * Palabras de tipo → categoría del directorio. Buscar «cabañas» antes no devolvía nada:
 * `cabanas` está en `ignoredWords`, así que la consulta quedaba sin palabras de nombre y no
 * había score. El cliente lo pidió así: «no me trae casi ningún alojamiento» y «hoteles en
 * general tiene que estar más fino».
 */
const typeWords: Record<string, string> = {
  lodge: "Lodges de pesca", lodges: "Lodges de pesca", pesca: "Lodges de pesca", fishing: "Lodges de pesca",
  cab: "Cabañas", cabs: "Cabañas", cabana: "Cabañas", cabanas: "Cabañas",
  apart: "Apart Hoteles", aparts: "Apart Hoteles", apartamento: "Apart Hoteles", apartamentos: "Apart Hoteles",
  aparthotel: "Apart Hoteles", aparthoteles: "Apart Hoteles",
  hostel: "Albergues - Hostel", hostels: "Albergues - Hostel",
  albergue: "Albergues - Hostel", albergues: "Albergues - Hostel",
  hostal: "Hosterias", hostales: "Hosterias", hosteria: "Hosterias", hosterias: "Hosterias",
  hotel: "Hotel", hoteles: "Hotel",
  camping: "Campings", campings: "Campings",
  alquiler: "Alquiler Turístico Temporario", alquileres: "Alquiler Turístico Temporario",
  temporario: "Alquiler Turístico Temporario", temporarios: "Alquiler Turístico Temporario",
  residencial: "Residenciales", residenciales: "Residenciales"
};

// Toda palabra de tipo se ignora como palabra de nombre: si no, «hostales» queda como nombre
// buscable y la consulta no llega nunca al camino de categoría (el singular «hostal» sí, porque
// estaba en la lista a mano). Se derivan, así no se puede volver a olvidar una.
const ignoredWordsBase = new Set([
  "hotel", "hoteles", "hote", "hostal", "hostel", "hostels", "hosteria", "hosterias",
  "cabana", "cabanas", "apart", "aparts", "apartamento", "apartamentos", "departamento", "departamentos",
  "aparthotel", "aparthoteles", "depto", "deptos", "dpto", "dptos", "bungalow", "bungalows",
  "alojamiento", "alojamientos", "alquiler", "turistico", "temporario", "camping", "campings",
  "residencial", "residenciales", "albergue", "albergues", "rural", "rurales", "areas",
  "de", "del", "el", "la", "las", "los", "en", "y"
]);
const ignoredWords = new Set([...ignoredWordsBase, ...Object.keys(typeWords)]);

export function lodgingNameWords(value: string) {
  return normalizePlaceText(value).split(" ").filter((word) => word && !ignoredWords.has(word));
}

export function municipalLodgingType(query: string) {
  const types = new Set(normalizePlaceText(query).split(" ").map((word) => typeWords[word]).filter(Boolean));
  return types.size === 1 ? [...types][0] : null;
}

/** Una sola letra omitida, agregada o cambiada; nunca corrige números de domicilio. */
function oneLetterAway(a: string, b: string) {
  if (a.length < 5 || b.length < 5 || /\d/.test(a + b) || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return edits + Number(i < a.length || j < b.length) <= 1;
}

// Nombre comercial corroborado en la ficha del establecimiento; Turismo conserva el nombre abreviado.
const commercialNames: Record<string, { municipalName: string; displayName?: string; aliases?: string[] }> = {
  "183": { municipalName: "Turismo", aliases: ["Hotel Turismo Patagonia", "Turismo Patagonia"] },
  "188": { municipalName: "Paraiso", displayName: "Hotel Paraíso Casa de Montaña" }
};
function commercialNameFor(lodging: CatalogueLodging) {
  const entry = commercialNames[lodging.id];
  return entry?.municipalName === lodging.name ? entry : undefined;
}
export function lodgingDisplayName(lodging: CatalogueLodging) {
  return commercialNameFor(lodging)?.displayName ?? lodging.name;
}
const importedAliases: Record<string, string[]> = Object.fromEntries([...new Set([...Object.keys(imported.aliases), ...Object.keys(fishing.aliases), ...Object.keys(additional.aliases)])]
  .map(id => [id, [...((imported.aliases as Record<string, string[]>)[id] ?? []), ...((fishing.aliases as Record<string, string[]>)[id] ?? []), ...((additional.aliases as Record<string, string[]>)[id] ?? [])]]));
const indexed = catalogueLodgings.map((lodging) => ({
  lodging,
  names: [...new Set([lodging.name, lodgingDisplayName(lodging), ...(importedAliases[lodging.id] ?? []),
    ...(commercialNameFor(lodging)?.aliases ?? [])])].map((name) => ({ name: normalizePlaceText(name), words: lodgingNameWords(name) })),
  address: normalizePlaceText(lodging.address),
  zone: normalizePlaceText(lodging.zone)
}));
const exactNameScore = 1000;

export function findMunicipalLodgings(query: string, limit?: number) {
  if (query.trim().length < 3) return [];
  const { name, context } = splitPlaceQuery(query);
  const normalizedContext = normalizePlaceText(context);
  const locality = normalizePlaceText(airportSearchLocality);
  // La localidad explícita siempre manda: no ofrecer homónimos de SMA en Junín.
  const localContext = !context || normalizedContext === "sma" || normalizedContext.includes(locality);
  const normalizedName = normalizePlaceText(name).replace(new RegExp(` (?:en )?(?:${locality}|sma)$`), "");
  const allLodgings = /^alojamientos?$/.test(normalizedName);
  const words = lodgingNameWords(normalizedName);
  // «cabañas» o «hosterías» solos devuelven la categoría completa del directorio; combinados con
  // un nombre («cabañas ñire») exigen las dos cosas. Sin nombre y sin tipo no hay resultado.
  const type = municipalLodgingType(normalizedName);
  const typeOnly = Boolean(type) && words.length === 0;
  return indexed.flatMap((item) => {
    if (!localContext && normalizedContext !== item.zone && !item.zone.includes(normalizedContext)) return [];
    if (allLodgings) return [{ ...item.lodging, score: 300 }];
    // El tipo filtra sólo cuando la consulta es puramente un tipo («cabañas»). Si además hay un
    // nombre («hotel del esquiador», «cabañas ñire»), el nombre manda y el tipo suma: si no, buscar
    // por el nombre de una hostería escrita «hotel …» la dejaría afuera.
    if (type && typeOnly && item.lodging.type !== type) return [];
    const nameScore = Math.max(...item.names.map((candidate) => {
      if (candidate.name === normalizedName) return exactNameScore;
      if (candidate.name.startsWith(normalizedName)) return 900;
      if (words.length && words.every((word) => candidate.words.includes(word))) return 800;
      if (words.length && words.every((word) => candidate.words.some((part) =>
        part === word || (word.length >= 3 && part.startsWith(word))))) return 700 + (words.length === candidate.words.length ? 10 : 0);
      if (words.length && words.every((word) => candidate.words.some((part) =>
        part === word || oneLetterAway(word, part)))) return 600;
      return 0;
    }));
    let score = nameScore || (/\d/.test(normalizedName) && item.address === normalizedName ? 500 : 0);
    if (type) score = typeOnly ? (score || 300) : (score ? score + 50 : 0);
    return score ? [{ ...item.lodging, score }] : [];
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "es") || a.id.localeCompare(b.id))
    .slice(0, typeOnly || allLodgings ? Infinity : limit ?? 8);
}

function matchingMunicipalLodgings(query: string) {
  // «Perito Moreno y» pide las esquinas, no los alojamientos de esa calle.
  if (intersectionStreets(query)[1] === "") return [];
  return findMunicipalLodgings(query);
}

export function suggestMunicipalLodgings(query: string): AirportPlaceSuggestion[] {
  return matchingMunicipalLodgings(query).map(municipalLodgingSuggestion);
}

/** Conserva el catálogo incluso sin Google/Photon; no confunde un nombre con un pin verificado. */
export function withMunicipalLodgings<T extends { label: string; source: string; point?: readonly number[] | null }>(query: string, external: T[]) {
  const ranked = matchingMunicipalLodgings(query).map(lodging => ({
    place: municipalLodgingSuggestion(lodging), exactName: lodging.score >= exactNameScore
  }));
  const municipal = ranked.map(({ place }) => place);
  // El nombre exacto manda sobre los pines de establecimientos parecidos.
  const exact = ranked.filter(({ exactName }) => exactName).map(({ place }) => place);
  const alternatives = ranked.filter(({ exactName }) => !exactName).map(({ place }) => place);
  const signature = (label: string) => lodgingNameWords(label.split(",")[0]).sort().join(" ");
  // La referencia revisada del catálogo tiene prioridad sobre coincidencias externas.
  // Conservamos otras direcciones para no confundir establecimientos homónimos.
  const matching = external.filter((place) => !("lodgingId" in place) && place.source !== "municipal" && place.source !== "georef"
    && (!("precision" in place) || place.precision === "exact")
    && municipal.some((local) => signature(local.label) === signature(place.label)));
  const matchingExact = matching.filter(place => exact.some(local => signature(local.label) === signature(place.label)));
  // «Quela y Quiñe» es una esquina. El parecido con el camping «Quila Quina» no debe desplazarla.
  const corners = isIntersectionQuery(query) ? external.filter(place =>
    (place.source === "georef" || place.source === "osm") && !("lodgingId" in place)
    && "precision" in place && place.precision === "exact" && isIntersectionQuery(place.label)
  ) : [];
  const combined: (T | AirportPlaceSuggestion)[] = [
    ...corners, ...exact.filter(place => place.point), ...matchingExact, ...exact.filter(place => !place.point),
    ...alternatives.filter(place => place.point), ...matching, ...alternatives.filter(place => !place.point), ...external
  ];
  return [...new Map(combined.map((place) => [
    "lodgingId" in place && place.lodgingId ? `lodging:${place.lodgingId}` : `${place.source}:${place.label}:${place.point?.join(",") ?? ""}`, place
  ])).values()];
}
