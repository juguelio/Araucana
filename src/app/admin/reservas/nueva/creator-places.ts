import { z } from "zod";
import { claveDeLugar } from "@/lib/booking/place-names";
import { airportSearchLocality } from "@/lib/airport/place-search-area";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { routeStopPoint } from "@/lib/booking/route-stops";
import { terminalConocida } from "@/lib/booking/terminals";
import { resolveMapPlace, suggestRouteMapPlaces } from "@/lib/operations/route-map-places";
import type { Lugar } from "./viaje-utils";

export const creatorServices = {
  aeropuerto: "Aeropuerto",
  regular: "Transporte público",
  especial: "Viajes especiales",
  excursion: "Excursiones",
  concesion: "Concesiones"
} as const;

export type CreatorService = keyof typeof creatorServices;
export const creatorPath = "/admin/reservas/nueva";
export const sma = airportSearchLocality;
export type CreatorPlace = {
  kind: "airport" | "locality" | "stop";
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

export type FlightField = "tramos" | "vuelo" | "abrir";

export function creatorHref(params: URLSearchParams, places: { from?: CreatorPlace; to?: CreatorPlace },
  service?: CreatorService, keep: FlightField[] = []) {
  const query = new URLSearchParams(params);
  // Estos campos pertenecen a un recorrido o vuelo anterior.
  for (const key of ["desde", "hacia", "origenLugar", "destinoLugar", "servicio", "sentido", "tramos", "vuelo", "abrir", "notice"]) query.delete(key);
  for (const key of keep) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  if (service) query.set("servicio", service);
  for (const [key, place] of [["origenLugar", places.from], ["destinoLugar", places.to]] as const) {
    if (place && !(service === "regular" && place.kind === "airport")) query.set(key, place.name);
  }
  return creatorPath + (query.size ? "?" + query.toString() : "");
}
