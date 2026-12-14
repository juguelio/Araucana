import { z } from "zod";
import { emptyLeg, legSchema, localInput, type Leg } from "@/lib/special-trips/data";
import { departureDay, legRoute, linkLegs } from "@/lib/special-trips/itinerary";
import { horaEfectivaDelVuelo, type HorarioDeVuelo } from "./effective-time";
import type { PrivateStop } from "./private-transfer";

// Solo los tramos terrestres. Los vuelos y las subidas/bajadas se guardan por separado.
export const privateItinerarySchema = z.array(z.object({
  beforeFlight: z.literal(true).optional(),
  origin: legSchema.shape.origin.min(1, "Completá el origen de cada parada."),
  destination: legSchema.shape.destination.min(1, "Completá el destino de cada parada."),
  originPoint: legSchema.shape.originPoint,
  destinationPoint: legSchema.shape.destinationPoint,
  originMode: z.enum(["auto", "manual"]),
  legKind: z.enum(["transfer", "outing"]),
  departureDate: z.iso.date().optional(),
  departure: z.union([z.literal(""), z.iso.datetime({ local: true, precision: -1 }).refine(v => !v.endsWith("Z"))])
}).refine(leg => Boolean(leg.departureDate) !== Boolean(leg.departure), "Elegí la fecha de cada parada.")).max(199);

export type PrivateItinerary = z.infer<typeof privateItinerarySchema>;

export function privateRoute(direction: string, stops: PrivateStop[], legs: Leg[], day: string) {
  const airport = { destination: "Aeropuerto Chapelco", point: [-40.0753, -71.1374] as [number, number] };
  const [from, to] = direction === "ARRIVAL" ? [airport, stops.at(-1)!] : [stops[0], airport];
  const first: Leg = { ...emptyLeg, origin: from.destination, originPoint: from.point ?? null,
    destination: to.destination, destinationPoint: to.point ?? null, departureDate: day };
  return linkLegs([first, ...legs]);
}

export type PrivateLeg = Leg & { beforeFlight?: true };

export function privateLegs(itinerary: PrivateItinerary): PrivateLeg[] {
  return itinerary.map(leg => ({ ...emptyLeg, ...leg }));
}

export function flightLocalTime(flight: HorarioDeVuelo<Date | string>) {
  return localInput(new Date(horaEfectivaDelVuelo(flight)));
}

// Una llegada toma como base el destino del traslado. Las paradas previas
// a una partida ya tienen su propia base y nunca heredan el aeropuerto.
export function linkPrivateItinerary(direction: string, stops: PrivateStop[], legs: PrivateLeg[], day: string): PrivateLeg[] {
  const before = legs.filter(leg => leg.beforeFlight);
  const after = legs.filter(leg => !leg.beforeFlight);
  return [...linkLegs(before).map(leg => ({ ...leg, beforeFlight: true as const })),
    ...privateRoute(direction, stops, after, day).slice(1)];
}

export function privateItineraryError(legs: readonly PrivateLeg[], start: string, end?: string) {
  const before = legs.filter(leg => leg.beforeFlight);
  if (before.length && !before[0].departure) return "Elegí la fecha y hora de salida del primer tramo.";
  return groundError(before, "", start) || groundError(legs.filter(leg => !leg.beforeFlight), start, end);
}

function groundError(legs: readonly Leg[], start: string, end?: string) {
  let previous = start;
  for (const [i, leg] of legs.entries()) {
    if (!leg.origin.trim() || !leg.destination.trim()) return `Completá el origen y el destino de la parada ${i + 1}.`;
    const day = departureDay(leg);
    if (!day) return `Elegí la fecha de la parada ${i + 1}.`;
    if (day < previous.slice(0, 10) || (leg.departure && leg.departure < previous)) {
      return `La parada ${i + 1} no puede salir antes del tramo anterior.`;
    }
    if (end && (day > end.slice(0, 10) || (leg.departure && leg.departure >= end))) {
      return `La parada ${i + 1} debe ser anterior al vuelo${start ? " de vuelta" : ""}.`;
    }
    if (leg.departure || day > previous.slice(0, 10)) previous = leg.departure || day;
  }
}

export function privateLegLabel(leg: PrivateItinerary[number]) {
  const day = (leg.departureDate || leg.departure.slice(0, 10)).split("-").reverse().join("/");
  const time = leg.departure.slice(11) || "Hora a definir";
  return `${leg.beforeFlight ? "Antes del vuelo · " : ""}${day} · ${time} · ${leg.legKind === "outing" ? "Paseo" : "Parada"} · ${legRoute({ ...emptyLeg, ...leg })}`;
}
