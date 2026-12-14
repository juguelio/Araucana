import { z } from "zod";
import { claveDeLugar } from "@/lib/booking/place-names";
import { airportPickupPointSchema } from "@/lib/airport/pickup-point-schema";
import { airportSearchLocality } from "@/lib/airport/place-search-area";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { routeStopPoint } from "@/lib/booking/route-stops";
import { terminalConocida } from "@/lib/booking/terminals";
import { regionalBases, resolveMapPlace, suggestRouteMapPlaces } from "@/lib/operations/route-map-places";
import type { Lugar } from "./viaje-utils";

export const creatorServices = {
  aeropuerto: "Aeropuerto",
  regular: "Transporte público",
  especial: "Viajes especiales",
  excursion: "Excursiones"
} as const;

export type CreatorService = keyof typeof creatorServices;
export const creatorPath = "/admin/reservas/nueva";
export const sma = airportSearchLocality;
export type CreatorPlace = {
  kind: "airport" | "locality" | "stop" | "private-stop";
  name: string;
  point?: PickupPoint;
};

export function routePlace(name: string, point?: CreatorPlace["point"]): CreatorPlace {
  const reference = resolveMapPlace(name);
  const canonical = reference?.name ?? name;
  const kind = canonical === "Aeropuerto Chapelco" ? "airport"
    : [sma, "Villa Traful", "Villa La Angostura"].includes(canonical) ? "locality" : "stop";
  return { kind, name: canonical, point: point ?? routeStopPoint(canonical) ?? reference?.coords ?? undefined };
}

export const airport = routePlace("Aeropuerto Chapelco");
export const sanMartin = routePlace(sma);
export const otherAirportBase = "Otra localidad";

export function serviceKey(value?: string): CreatorService | undefined {
  return value && Object.hasOwn(creatorServices, value) ? value as CreatorService : undefined;
}

/** El catálogo se arma con lugares de las rutas. Las referencias del mapa sólo aportan alias y coordenadas. */
export function baseChoices(...groups: Lugar[][]): Lugar[] {
  const choices = new Map<string, Lugar>();
  for (const group of groups) {
    for (const item of group) {
      const place = routePlace(item.nombre, item.point);
      const key = claveDeLugar(place.name);
      if (!choices.has(key)) choices.set(key, { nombre: place.name, point: place.point, salidas: item.salidas });
    }
  }
  return [...choices.values()];
}

export function matchingBases(query: string, choices: Lugar[]) {
  const term = claveDeLugar(query);
  if (!term) return choices;
  const aliases = new Set(suggestRouteMapPlaces(query).map(place => claveDeLugar(place.name)));
  return choices.filter(({ nombre }) =>
    claveDeLugar(nombre).includes(term) || aliases.has(claveDeLugar(nombre)) ||
    claveDeLugar(terminalConocida(nombre) ?? "").includes(term)
  );
}

export function airportGroundBases(bases: Lugar[]) {
  return baseChoices(bases, regionalBases.map(({ name, coords }) => ({ nombre: name, point: coords, salidas: 0 })),
    [{ nombre: otherAirportBase, salidas: 0 }]).filter(base => base.nombre !== airport.name);
}

export type CreatorChoice = Lugar & { special?: true };

export function matchingCreatorChoices(query: string, bases: Lugar[], specialBases?: Lugar[]): CreatorChoice[] {
  const baseMatches = matchingBases(query, bases);
  if (!specialBases || !query.trim()) return baseMatches;
  const references = suggestRouteMapPlaces(query).map(place => ({ nombre: place.name, salidas: 0 }));
  const others = baseChoices(matchingBases(query, specialBases), references);
  const listed = new Set(baseMatches.map(place => claveDeLugar(place.nombre)));
  return [...baseMatches, ...others.filter(place => !listed.has(claveDeLugar(place.nombre)))
    .map(place => ({ ...place, special: true as const }))];
}

const legacyPlace = z.object({
  kind: z.enum(["airport", "locality", "stop", "lodging", "address"]),
  name: z.string().max(500),
  locality: z.string().max(160).optional(),
});

/** Un enlace anterior puede contener un hotel o una dirección. Sólo su localidad puede identificar una base. */
export function readCreatorPlace(value: string | undefined, bases: Lugar[]): CreatorPlace | undefined {
  if (!value || value.length > 2500) return;
  let name: string | undefined = value.trim();
  if (name.startsWith("{")) {
    try {
      const place = legacyPlace.parse(JSON.parse(name));
      name = place.kind === "address" || place.kind === "lodging" ? place.locality : place.name;
    } catch {
      return;
    }
  }
  if (!name) return;
  const key = claveDeLugar(routePlace(name).name);
  const base = bases.find(item => claveDeLugar(item.nombre) === key);
  return base ? routePlace(base.nombre, base.point) : undefined;
}

export function farePlace(place: CreatorPlace | undefined, candidates: Lugar[]) {
  if (!place || place.kind === "airport") return;
  const key = claveDeLugar(place.name);
  return candidates.find(candidate => claveDeLugar(routePlace(candidate.nombre).name) === key)?.nombre;
}

export function airportDirection(from?: CreatorPlace, to?: CreatorPlace) {
  if (from?.kind === "airport" && to?.kind !== "airport") return "ARRIVAL";
  if (to?.kind === "airport" && from?.kind !== "airport") return "DEPARTURE";
}

export function airportEndpoints(from?: CreatorPlace, to?: CreatorPlace, previousDirection?: string | null) {
  if (from?.kind === "airport") return { from, to: to?.kind === "airport" ? sanMartin : to };
  if (to?.kind === "airport") return { from, to };
  if (from && !to) return { from, to: airport };
  if (to && !from) return { from: airport, to };

  const arrival = previousDirection === "ARRIVAL" ||
    (previousDirection !== "DEPARTURE" && to?.name === sma && from?.name !== sma);
  return arrival ? { from: airport, to: to ?? sanMartin } : { from: from ?? sanMartin, to: airport };
}

const privateStopPlace = z.object({
  kind: z.literal("private-stop"), name: z.string().trim().min(1).max(200), point: airportPickupPointSchema.optional()
});

export function readPrivateStop(raw?: string) {
  if (!raw?.startsWith("{") || raw.length > 2500) return;
  try { return privateStopPlace.safeParse(JSON.parse(raw)).data; } catch { return; }
}

export function isChapelcoAirport(name: string) {
  // Los geocodificadores suelen añadir la localidad después del nombre del aeropuerto.
  return routePlace(name.split(",")[0]).kind === "airport";
}

export function specialAirportRoute(origin: string, destination: string, originPoint?: PickupPoint | null, destinationPoint?: PickupPoint | null) {
  if (!origin.trim() || !destination.trim()) return;
  const arrives = isChapelcoAirport(origin);
  const departs = isChapelcoAirport(destination);
  if (arrives === departs) return;
  const name = (arrives ? destination : origin).trim();
  const coords = arrives ? destinationPoint : originPoint;
  const base = routePlace(name, coords ?? undefined);
  const ground: CreatorPlace = base.name === sma && !coords ? sanMartin :
    { kind: "private-stop", name: name.slice(0, 200), point: base.point };
  return arrives ? { from: airport, to: ground } : { from: ground, to: airport };
}

export type CreatorNavigation = {
  keep?: ("tramos" | "vuelo" | "abrir")[];
  swap?: boolean;
  openFirstFlight?: boolean;
  specialPlace?: { field: "origenEspecial" | "destinoEspecial"; name: string };
};

export function creatorHref(params: URLSearchParams, places: { from?: CreatorPlace; to?: CreatorPlace },
  service?: CreatorService, { keep = [], swap = false, openFirstFlight = false, specialPlace }: CreatorNavigation = {}) {
  const query = new URLSearchParams(params);
  // Estos campos pertenecen a un recorrido o vuelo anterior.
  for (const key of ["desde", "hacia", "origenLugar", "destinoLugar", "origenEspecial", "destinoEspecial", "servicio", "sentido", "tramos", "vuelo", "abrir", "notice"]) query.delete(key);
  for (const key of keep) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  // El regular recuerda en qué extremo iba Chapelco para volver al traslado después de editar o recargar.
  if (service === "regular") {
    const previous = params.get("sentido");
    let direction = airportDirection(places.from, places.to);
    if (!direction && (previous === "ARRIVAL" || previous === "DEPARTURE")) {
      direction = swap ? (previous === "ARRIVAL" ? "DEPARTURE" : "ARRIVAL") : previous;
    }
    if (direction) query.set("sentido", direction);
  }
  if (service === "aeropuerto" && openFirstFlight) query.set("abrir", "ida");
  if (service) query.set("servicio", service);
  for (const [key, place] of [["origenLugar", places.from], ["destinoLugar", places.to]] as const) {
    if (place && !(service === "regular" && place.kind === "airport")) query.set(key, place.kind === "private-stop" ? JSON.stringify(place) : place.name);
  }
  if (service === "especial" && specialPlace) query.set(specialPlace.field, specialPlace.name);
  return creatorPath + (query.size ? "?" + query.toString() : "");
}
