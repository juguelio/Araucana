import { numberedStreetReference } from "./numbered-street";
import { suggestLocalPlaces } from "./local-place-catalogue";
import { localStreetReference, streetKey } from "./street-reference";
import { z } from "zod";
import { ApiError } from "@/lib/api/responses";
import { lookupAirportIntersection } from "./intersection-lookup";
import { suggestRouteMapPlaces } from "@/lib/operations/route-map-places";
import {
  airportSearchBounds, regionalPlaceSearchBounds, airportSearchCenter, airportSearchLocality, intersectionStreets, isIntersectionQuery,
  lodgingSearchQuery, normalizePlaceText, prioritizeLocalPlaces, splitPlaceQuery, splitStreetAddress
} from "./place-search-area";
import type { PickupPoint } from "./pickup-zone";
import { lookupStreetAddresses } from "./street-address-lookup";
import { getVerifiedLodgingLocation } from "./lodging-locations";
import { municipalLodgings, suggestMunicipalLodgings, withMunicipalLodgings } from "./lodging-catalogue";

/**
 * Cuánto se sabe del punto. `approximate` solo no distingue "la fuente ubicó la
 * altura de forma gruesa" de "sólo conocemos la calle", y el operador necesita
 * saber qué está confirmando.
 */
export type PickupPrecision = "exact" | "interpolated" | "street" | "none";

export type AirportPlaceSuggestion = {
  label: string;
  detail?: string;
  precision: PickupPrecision;
  /**
   * `null` cuando el nomenclador municipal confirma el domicilio pero ningún
   * geocoder tiene sus coordenadas: el domicilio se puede cargar igual y el
   * punto lo marca el operador en el mapa. Nunca se inventan coordenadas.
   */
  point: PickupPoint | null;
  source: "georef" | "locationiq" | "photon" | "municipal" | "establishment" | "directory" | "osm" | "reference";
  lodgingId?: string;
  isLodging?: true;
  locationMatch?: "address" | "establishment";
  coordinateSourceUrl?: string;
  coordinateSource?: "georef" | "locationiq" | "photon" | "osm";
  approximate: boolean;
};

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);
const photonResponse = z.object({
  features: z.array(z.object({
    geometry: z.object({ type: z.literal("Point"), coordinates: z.tuple([longitude, latitude]) }),
    properties: z.object({
      name: z.string().optional(),
      street: z.string().optional(),
      housenumber: z.string().optional(),
      city: z.string().optional(),
      district: z.string().optional(),
      state: z.string().nullish(),
      country: z.string().nullish(),
      osm_key: z.string().optional(),
      osm_value: z.string().optional(),
      type: z.string().optional()
    })
  }))
});
const locationIqResponse = z.array(z.object({
  lat: z.coerce.number().pipe(latitude),
  lon: z.coerce.number().pipe(longitude),
  display_name: z.string(),
  type: z.string().optional(),
  class: z.string().optional()
}));

const nominatimStreetResponse = z.array(z.object({
  display_name: z.string(),
  class: z.string(),
  lat: z.coerce.number().pipe(latitude),
  lon: z.coerce.number().pipe(longitude)
}));

/** Punto del eje de la calle cuando ninguna fuente tiene la altura exacta. */
const streetPointCache = new Map<string, { point: PickupPoint | null; at: number; ttl: number }>();
const streetPointHitTtl = 6 * 60 * 60 * 1000;
const streetPointMissTtl = 30 * 60 * 1000;

/** Sólo para tests: el cache vive mientras viva el proceso. */
export function resetStreetPointCache() {
  streetPointCache.clear();
}

const { south, west, north, east } = airportSearchBounds;
const viewbox = [west, south, east, north].join(",");
const lodgingTypes = new Set(["hotel", "guest_house", "hostel", "apartment", "chalet", "motel", "camp_site", "alpine_hut"]);
const areaTypes = new Set(["city", "locality", "district", "suburb", "neighbourhood", "quarter", "village", "street", "road"]);
const regionalTypes = new Set(["country", "state", "province", "region", "county", "municipality", "town", "postcode"]);

function locationIqAutocomplete() {
  const endpoint = process.env.AIRPORT_GEOCODER_URL;
  const key = process.env.AIRPORT_GEOCODER_KEY;
  if (!endpoint || !key) return null;
  const { hostname } = new URL(endpoint);
  if (hostname !== "locationiq.com" && !hostname.endsWith(".locationiq.com")) return null;
  const url = new URL("https://api.locationiq.com/v1/autocomplete");
  url.searchParams.set("key", key);
  return url;
}

type SearchScope = "shared" | "private" | "worldwide";

async function lookupNamedPlaces(query: string, requestSignal: AbortSignal, scope: SearchScope = "shared"): Promise<AirportPlaceSuggestion[]> {
  const locationIqUrl = locationIqAutocomplete();
  const photonEndpoint = process.env.AIRPORT_PHOTON_URL
    || (process.env.NODE_ENV === "development" ? "https://photon.komoot.io/api/" : "");
  if (locationIqUrl) {
    try {
      return await fetchNamedPlaces(locationIqUrl, "locationiq", query, requestSignal, scope);
    } catch (error) {
      if (scope !== "worldwide" || !photonEndpoint || requestSignal.aborted) throw error;
    }
  }
  if (photonEndpoint) return fetchNamedPlaces(new URL(photonEndpoint), "photon", query, requestSignal, scope);
  throw new ApiError("ADDRESS_LOOKUP_UNAVAILABLE", "El buscador de lugares no está disponible. Podés marcar el punto en el mapa.", 503);
}

async function fetchNamedPlaces(url: URL, provider: "locationiq" | "photon", query: string, requestSignal: AbortSignal, scope: SearchScope): Promise<AirportPlaceSuggestion[]> {
  const { lat, lng } = airportSearchCenter;
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "6");
  if (provider === "locationiq") url.searchParams.set("accept-language", "es");
  if (scope === "worldwide") {
    // Una instancia de Photon configurada para aeropuerto puede traer sesgo en su URL.
    for (const param of ["bbox", "lat", "lon", "countrycode", "countrycodes", "viewbox", "bounded"]) url.searchParams.delete(param);
  } else {
    const area = scope === "private" ? regionalPlaceSearchBounds : airportSearchBounds;
    const bounds = [area.west, area.south, area.east, area.north].join(",");
    const params = provider === "locationiq"
      ? { viewbox: bounds, bounded: "1", countrycodes: "ar" }
      : { bbox: bounds, lat: String(lat), lon: String(lng) };
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  }

  try {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(6000)]);
    const response = await fetch(url, { cache: "no-store", signal });
    if (response.status === 404) return [];
    if (!response.ok) throw new Error("Geocoder unavailable");
    const payload = await response.json();

    if (provider === "locationiq") {
      return localResults(locationIqResponse.parse(payload).map((place) => {
        const type = place.type ?? "";
        const coarse = areaTypes.has(type) || ["place", "boundary", "highway"].includes(place.class ?? "") ||
          (scope !== "shared" && regionalTypes.has(type));
        return {
          ...(place.class === "tourism" && lodgingTypes.has(place.type ?? "") ? { isLodging: true as const } : {}),
          label: place.display_name, point: [place.lat, place.lon] as PickupPoint, source: "locationiq" as const,
          approximate: coarse, precision: coarse ? "interpolated" as const : "exact" as const
        };
      }), scope);
    }

    return localResults(photonResponse.parse(payload).features.flatMap(({ properties, geometry }) => {
      const { name, street, housenumber, district, city, type } = properties;
      const address = [street, housenumber].filter(Boolean).join(" ");
      const primary = name || address;
      const region = scope === "shared" ? [] : [properties.state, properties.country];
      const label = [...new Set([primary, address, district, city, ...region].filter(Boolean))].join(", ");
      if (!label) return [];
      const [lon, lat] = geometry.coordinates;
      const coarse = areaTypes.has(type ?? "") || (scope !== "shared" && regionalTypes.has(type ?? ""));
      return [{ ...(properties.osm_key === "tourism" && lodgingTypes.has(properties.osm_value ?? "") ? { isLodging: true as const } : {}), label, point: [lat, lon] as PickupPoint, source: "photon" as const, approximate: coarse, precision: coarse ? "interpolated" as const : "exact" as const }];
    }), scope);
  } catch {
    throw new ApiError("ADDRESS_LOOKUP_UNAVAILABLE", "No pudimos buscar lugares. Podés marcar el punto en el mapa.", 503);
  }
}

function localResults(matches: AirportPlaceSuggestion[], scope: SearchScope) {
  if (scope !== "private") return matches;
  const { south, west, north, east } = regionalPlaceSearchBounds;
  return matches.filter(({ point }) => point && point[0] >= south && point[0] <= north && point[1] >= west && point[1] <= east);
}

async function nominatimStreetPoint(street: string, city: string, requestSignal: AbortSignal): Promise<{ point: PickupPoint | null; answered: boolean }> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({
    q: `${street}, ${city}`,
    format: "jsonv2",
    limit: "1",
    countrycodes: "ar"
  }).toString();
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(4000)]);
  const response = await fetch(url, {
    cache: "no-store",
    signal,
    headers: {
      "User-Agent": "AraucanaViajes/1.0 (contacto@araucana.com.ar)",
      "Accept-Language": "es"
    }
  });
  if (!response.ok) return { point: null, answered: false };
  const [place] = nominatimStreetResponse.parse(await response.json());
  const valid = place?.class === "highway" && matchesLocality(place.display_name, city)
    && streetKey(place.display_name.split(",")[0]) === streetKey(street);
  return { point: valid ? [place.lat, place.lon] : null, answered: true };
}

/**
 * Busca dónde cae la calle para anclar el pin cuando nadie tiene esa altura.
 * Primero el geocoder comercial de la app y, si no la conoce o está limitado,
 * OpenStreetMap. Se cachea para no repetir la consulta por cada búsqueda.
 */
async function lookupStreetPoint(street: string, city: string, requestSignal: AbortSignal, scope: SearchScope): Promise<PickupPoint | null> {
  const key = `${scope}:${streetKey(street)},${normalizePlaceText(city)}`;
  const cached = streetPointCache.get(key);
  if (cached && Date.now() - cached.at < cached.ttl) return cached.point;

  const named = await lookupNamedPlaces(`${street}, ${city}`, requestSignal, scope).catch(() => []);
  const match = named.find((candidate) => candidate.point
    && candidate.approximate && matchesLocality(candidate.label, city)
    && streetKey(candidate.label.split(",")[0]) === streetKey(street));
  let point = match?.point ?? null;
  let answered = Boolean(match);
  if (!point) {
    const nominatim = await nominatimStreetPoint(street, city, requestSignal)
      .catch(() => ({ point: null, answered: false }));
    point = nominatim.point;
    answered ||= nominatim.answered;
  }
  // Un timeout o un 429 no se cachea: el próximo intento puede resolverlo.
  if (!requestSignal.aborted && (point || answered)) {
    streetPointCache.set(key, { point, at: Date.now(), ttl: point ? streetPointHitTtl : streetPointMissTtl });
  }
  return point;
}

export function matchesStreetNumber(label: string, street: string, number: string, allowShortName = true) {
  const parts = label.split(",").map(normalizePlaceText);
  // Una dirección puede venir precedida por el nombre del hotel.
  return parts.slice(0, 2).some((part, index) => {
    const address = splitStreetAddress(part);
    const matchedStreet = part === number ? parts[index + 1] : address?.number === number ? address.street : undefined;
    if (!matchedStreet) return false;
    const actual = streetKey(matchedStreet);
    const target = streetKey(street);
    return actual === target || (allowShortName && actual.endsWith(` ${target}`));
  });
}

// GeoRef registra el nombre oficial; en OpenStreetMap el orden de los nombres está invertido.
const nunezStreet = new Set(["doctor ernesto luis nunez", "dr ernesto luis nunez", "ernesto luis nunez", "luis ernesto nunez"]);

const calleGenerica = new Set(["avenida", "av", "calle", "ruta", "pasaje", "camino", "boulevard", "bv", "nacional", "provincial"]);
const tratamiento = new Set(["doctor", "dr", "dra", "ingeniero", "ing", "presidente", "coronel", "teniente", "fray", "general", "comandante", "sargento", "cabo", "padre", "licenciado", "lic"]);

function tokensDeCalle(value: string) {
  return normalizePlaceText(value).split(" ").filter((token) => token && !calleGenerica.has(token) && !tratamiento.has(token));
}

function distanciaDeEdicion(a: string, b: string) {
  const fila = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const guardado = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1));
      anterior = guardado;
    }
  }
  return fila[b.length];
}

/** Igualdad tolerante a una letra de diferencia: «Curruhinca» entra con «Curruhuinca». */
function mismoToken(a: string, b: string) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 2) return false;
  return distanciaDeEdicion(a, b) <= 2;
}

/**
 * ¿La calle que devuelve el nomenclador es la que se pidió? Compara por palabras (sin tratamientos ni
 * genéricos como «avenida»), así «Ingeniero White» entra con «White» y «Curruhinca» con «Cacique
 * Curruhuinca», pero una homónima inventada («Doctor Ficticio Perez» → «Teniente Coronel Perez») no (#352).
 * Tiene que coincidir cada palabra pedida: compartir sólo el apellido no alcanza.
 */
export function streetNameMatches(requested: string, official: string) {
  const pedidas = tokensDeCalle(requested);
  const oficiales = tokensDeCalle(official);
  if (!pedidas.length || !oficiales.length) return false;
  return pedidas.every((token) => oficiales.some((candidato) => mismoToken(token, candidato)));
}
const nunezStreetReference = {
  point: [-40.135793, -71.2972797] as PickupPoint,
  coordinateSourceUrl: "https://www.openstreetmap.org/way/169405015"
};

function matchesLocality(label: string, city: string) {
  return label.split(",").slice(1).some((part) => normalizePlaceText(part) === normalizePlaceText(city));
}

function nearbyDowntownReference(street: string, number: string, city: string): AirportPlaceSuggestion | null {
  if (normalizePlaceText(city) !== normalizePlaceText(airportSearchLocality) || !/^\d+$/.test(number)) return null;
  const height = Number(number);
  let nearest: PickupPoint | null = null;
  let distance = Infinity;
  for (const lodging of municipalLodgings) {
    if (lodging.zone !== "Centro") continue;
    const match = /^(.+?)\s+(?:n[.º°o]*\s*)?(\d+)\b/iu.exec(lodging.address);
    if (!match || streetKey(match[1]) !== streetKey(street)) continue;
    const other = Number(match[2]);
    const difference = Math.abs(height - other);
    if (Math.floor(other / 100) !== Math.floor(height / 100) || difference >= distance) continue;
    const location = getVerifiedLodgingLocation(lodging);
    if (!location || location.precision === "street") continue;
    nearest = location.point;
    distance = difference;
  }
  return nearest ? { label: `${street} ${number}, ${city}`, point: nearest, source: "municipal", approximate: true, precision: "street" } : null;
}

async function suggestStreetAddress(name: string, context: string, address: NonNullable<ReturnType<typeof splitStreetAddress>>, signal: AbortSignal, scope: SearchScope) {
  const areas = context.split(",").map(part => part.trim());
  const locality = areas.find(part => normalizePlaceText(part) === normalizePlaceText(airportSearchLocality))
    || areas[0] || airportSearchLocality;
  const block = numberedStreetReference(address.street, address.number, locality);
  const nearby = nearbyDowntownReference(address.street, address.number, locality);
  // Las calles homónimas pueden compartir municipio. Una cuadra verificada permite
  // descartar un punto a kilómetros de esa altura incluso si la etiqueta coincide.
  const plausible = (point: PickupPoint | null) => !nearby?.point || (point !== null
    && Math.abs(point[0] - nearby.point[0]) < 0.01 && Math.abs(point[1] - nearby.point[1]) < 0.015);
  const street = normalizePlaceText(address.street);
  const named = await lookupNamedPlaces(`${name}, ${locality}`, signal, scope).catch((error: unknown) => error);
  const exact = Array.isArray(named)
    ? named.filter((match) => plausible(match.point) && matchesLocality(match.label, locality) && matchesStreetNumber(match.label, street, address.number))
    : [];
  // Un proveedor puede devolver la calle y altura correctas con el pin en una calle paralela.
  const exactos = exact.filter(match => match.precision === "exact" && !match.approximate &&
    (!block?.point || (match.point && Math.hypot((match.point[0] - block.point[0]) * 111200,
      (match.point[1] - block.point[1]) * 85000) <= 45)));
  if (signal.aborted) return [];
  if (exactos.length) return block ? exactos.map(match => ({ ...match, label: block.label })) : exactos;
  if (block) return [block];

  const localNunez = nunezStreet.has(street) && normalizePlaceText(locality.split(",")[0]) === normalizePlaceText(airportSearchLocality);
  const officialQuery = localNunez ? `Doctor Ernesto Luis Núñez ${address.number}` : name;
  const official = await lookupStreetAddresses(officialQuery, locality, signal).catch(() => []);
  const suggestions: AirportPlaceSuggestion[] = [];
  const requestedStreet = streetKey(localNunez ? "Doctor Ernesto Luis Núñez" : address.street);
  const sameStreet = official.filter((match) => streetKey(match.calle.nombre) === requestedStreet
    || streetNameMatches(localNunez ? "Doctor Ernesto Luis Núñez" : address.street, match.calle.nombre));
  const knownStreet = localStreetReference(address.street, address.number, locality);
  // Sin coincidencia de nombre no se ofrece la calle que devolvió el nomenclador (#352): antes se usaba
  // cualquier resultado y una consulta inventada terminaba mostrando otra calle como dirección válida.
  const relevant = sameStreet;
  for (const match of relevant) {
    if (normalizePlaceText(match.localidad_censal.nombre) !== normalizePlaceText(locality)) continue;
    if (String(match.altura.valor) !== address.number || signal.aborted) continue;
    const officialStreet = match.calle.nombre.toLocaleLowerCase("es").replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase("es"));
    const { nombre: city } = match.localidad_censal;
    const label = `${officialStreet} ${address.number}, ${city}`;
    const { lat, lon } = match.ubicacion;
    if (lat !== null && lon !== null && plausible([lat, lon])) {
      suggestions.push({ label, point: [lat, lon], source: "georef", approximate: true, precision: "interpolated" });
      continue;
    }

    const candidates = await lookupNamedPlaces(label, signal, scope).catch(() => []);
    const canonical = normalizePlaceText(officialStreet);
    const canonicalExact = candidates.filter((candidate) => plausible(candidate.point) && matchesLocality(candidate.label, city) && matchesStreetNumber(candidate.label, canonical, address.number));
    if (canonicalExact.length) {
      suggestions.push(...canonicalExact);
      continue;
    }
    if (localNunez && nunezStreet.has(canonical) && normalizePlaceText(city) === normalizePlaceText(airportSearchLocality)) {
      const mapStreet = "Luis Ernesto Núñez";
      const mapped = street === normalizePlaceText(mapStreet) ? [] :
        await lookupNamedPlaces(`${mapStreet} ${address.number}, ${airportSearchLocality}`, signal).catch(() => []);
      const atNumber = mapped.find((candidate) => matchesStreetNumber(candidate.label, normalizePlaceText(mapStreet), address.number));
      if (signal.aborted) return [];
      suggestions.push(atNumber
        ? { ...atNumber, label }
        : { ...nunezStreetReference, label, source: "georef", approximate: true, precision: "street" });
      continue;
    }
    const local = nearby ?? localStreetReference(officialStreet, address.number, city);
    if (local) {
      suggestions.push(local);
      continue;
    }
    const reference = candidates.find((candidate) => candidate.approximate && matchesLocality(candidate.label, city)
      && normalizePlaceText(candidate.label.split(",")[0]) === canonical);
    if (reference) {
      suggestions.push({ ...reference, label, approximate: true, precision: "street" });
      continue;
    }
    // La altura exacta no está en ningún geocoder, pero la calle puede estarlo:
    // se ancla el pin sobre el eje para que el operador lo arrastre hasta la altura.
    const streetPoint = await lookupStreetPoint(officialStreet, city, signal, scope);
    if (streetPoint) {
      suggestions.push({ label, point: streetPoint, source: "georef", approximate: true, precision: "street" });
      continue;
    }
    // Tampoco la calle: GeoRef tiene el domicilio y ningún geocoder la conoce.
    // Se ofrece igual; el punto se marca en el mapa.
    suggestions.push({ label, point: null, source: "georef", approximate: true, precision: "none" });
  }
  if (!suggestions.length && !signal.aborted) {
    // Respaldo: el punto interpolado del proveedor, pero sólo si el nomenclador no aportó nada mejor.
    if (nearby) return [nearby];
    if (exact.length) return exact;
    if (knownStreet) return [knownStreet];
    if (!Array.isArray(named)) throw named;
  }
  return suggestions;
}

function distinctPlaces(matches: AirportPlaceSuggestion[]) {
  return [...new Map(matches.map(match => [
    `${match.label}:${match.point ? match.point.join(",") : "sin-punto"}`, match
  ])).values()];
}

export async function suggestProviderAirportPlaces(query: string, signal: AbortSignal, scope: SearchScope = "shared"): Promise<AirportPlaceSuggestion[]> {
  if (scope === "worldwide") {
    const text = query.trim();
    return text.length >= 3 && !signal.aborted ? distinctPlaces(await lookupNamedPlaces(text, signal, scope)) : [];
  }
  const intersection = isIntersectionQuery(query);
  if (intersection) {
    const corners = await lookupAirportIntersection(query, signal).catch(() => []);
    if (corners.length > 0) {
      return corners.map((corner) => ({ ...corner, approximate: false, precision: "exact" as const }));
    }
    if (!intersectionStreets(query)[1]) return [];
  }

  const search = query.replace(/^barrio\s+/i, "");
  if (search.length < 3 || signal.aborted) return [];
  const { name, context } = splitPlaceQuery(search);
  const address = splitStreetAddress(name);
  const matches = address
    ? await suggestStreetAddress(name, context, address, signal, scope)
    : await lookupNamedPlaces(search, signal, scope);
  const lodgingQuery = !address && lodgingSearchQuery(search);
  if (lodgingQuery && !signal.aborted) {
    // Complementa el nombre literal: «Hotel del Esquiador» puede estar registrado
    // como «Hostal del Esquiador».
    matches.push(...await lookupNamedPlaces(lodgingQuery, signal, scope).catch(() => []));
  }
  const unique = distinctPlaces(matches);
  const ranked = context ? unique : prioritizeLocalPlaces(unique, (place) => place.label);
  if (!intersection || address) return ranked;
  // «Ma y Pa» también se puede buscar por nombre. La dirección de un comercio
  // sobre una sola de las calles no lo convierte en una esquina.
  const parts = intersectionStreets(lodgingQuery || query).map(normalizePlaceText);
  return ranked.filter((place) => {
    const primary = ` ${normalizePlaceText(place.label.split(",")[0])}`;
    return parts.every((part) => primary.includes(` ${part}`));
  });
}

export async function suggestAirportPlaces(query: string, signal: AbortSignal, scope: SearchScope = "shared"): Promise<AirportPlaceSuggestion[]> {
  if (signal.aborted) return [];
  if (scope !== "worldwide" && !isIntersectionQuery(query)) {
    const local = suggestLocalPlaces(query);
    if (local.length && splitStreetAddress(splitPlaceQuery(query).name)) return withMunicipalLodgings(query, local);
    if (scope === "private") {
      const references = suggestRouteMapPlaces(query).slice(0, 4);
      if (references.length) return [
        ...references.map(({ name, coords }): AirportPlaceSuggestion => ({
          label: name, point: coords, source: "reference", approximate: true, precision: "interpolated"
        })),
        ...withMunicipalLodgings(query, local)
      ];
    }
    const lodgings = suggestMunicipalLodgings(query);
    if (lodgings.length) return withMunicipalLodgings(query, []);
    if (local.length) return local;
  }
  try {
    const external = await suggestProviderAirportPlaces(query, signal, scope);
    if (signal.aborted) return [];
    return scope === "worldwide" ? external : withMunicipalLodgings(query, external);
  } catch (error) {
    if (signal.aborted) return [];
    if (scope === "worldwide") throw error;
    const municipal = suggestMunicipalLodgings(query);
    if (municipal.length) return municipal;
    throw error;
  }
}
