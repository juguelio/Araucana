import { z } from "zod";
import { claveDeLugar } from "@/lib/booking/place-names";
import { airportSearchLocality } from "@/lib/airport/place-search-area";
import type { AirportPlaceSuggestion } from "@/lib/airport/place-suggestions";
import type { AirportSelectedPlace } from "@/components/airport-place-search";
import { routeStopPoint } from "@/lib/booking/route-stops";
import { resolveMapPlace } from "@/lib/operations/route-map-places";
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
const placeSchema = z.object({
  kind: z.enum(["airport", "locality", "stop", "lodging", "address"]),
  name: z.string().trim().min(1).max(500),
  label: z.string().trim().min(1).max(500),
  locality: z.string().trim().min(1).max(160).optional(),
  point: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]).optional(),
  lodgingId: z.string().max(80).optional(),
  precision: z.enum(["exact", "interpolated", "street", "none"]).optional(),
  approximate: z.boolean().optional(),
  source: z.enum(["georef", "locationiq", "photon", "municipal", "establishment", "osm", "google"]).optional()
});
export type CreatorPlace = z.infer<typeof placeSchema>;

export function readCreatorPlace(value?: string): CreatorPlace | undefined {
  if (!value || value.length > 2500) return;
  try {
    return placeSchema.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}

export function routePlace(name: string, point?: CreatorPlace["point"]): CreatorPlace {
  const reference = resolveMapPlace(name);
  const canonical = reference?.name ?? name;
  const kind = canonical === "Aeropuerto Chapelco" ? "airport"
    : [sma, "Villa Traful", "Villa La Angostura"].includes(canonical) ? "locality" : "stop";
  return { kind, name: canonical, label: canonical, point: point ?? routeStopPoint(canonical) ?? reference?.coords ?? undefined };
}

export const airport = routePlace("Aeropuerto Chapelco");
export const sanMartin = routePlace(sma);

export function serviceKey(value?: string): CreatorService | undefined {
  return value && Object.hasOwn(creatorServices, value) ? value as CreatorService : undefined;
}

export function fromSuggestion(match: Omit<AirportPlaceSuggestion, "source"> & { source: AirportSelectedPlace["source"] }, places: Lugar[], lodgingName?: string): CreatorPlace {
  const label = match.label.trim().slice(0, 500);
  const name = lodgingName ?? (label.split(",")[0].trim() || label);
  if (!match.lodgingId && resolveMapPlace(name)?.name === airport.name) return airport;
  const names = match.label.split(/[,·]/).map(claveDeLugar);
  const locality = match.lodgingId ? sma : [sma, ...places.map(p => p.nombre)].find(p => names.includes(claveDeLugar(p)));
  return { kind: match.lodgingId ? "lodging" : "address", name, label, locality,
    point: match.point ?? undefined, lodgingId: match.lodgingId, precision: match.precision,
    approximate: match.approximate, source: match.source };
}

export function farePlace(place: CreatorPlace | undefined, candidates: Lugar[]) {
  if (!place || place.kind === "airport") return;
  const name = place.kind === "address" || place.kind === "lodging" ? place.locality : place.name;
  if (!name) return;
  return (candidates.find(p => claveDeLugar(p.nombre) === claveDeLugar(name))
    ?? candidates.find(p => claveDeLugar(routePlace(p.nombre).name) === claveDeLugar(name)))?.nombre;
}

export function pickupPlace(place?: CreatorPlace): AirportSelectedPlace | undefined {
  if (!place || place.kind === "airport" || place.kind === "locality") return;
  return { label: place.label, lodgingName: place.kind === "lodging" ? place.name : undefined,
    point: place.point ?? null, approximate: place.approximate ?? true, precision: place.precision ?? (place.point ? "interpolated" : "none"),
    source: place.source ?? "georef" };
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
  if (places.from) query.set("origenLugar", JSON.stringify(places.from));
  if (places.to) query.set("destinoLugar", JSON.stringify(places.to));
  return creatorPath + (query.size ? "?" + query.toString() : "");
}
