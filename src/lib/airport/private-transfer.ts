import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { privateItinerarySchema } from "./private-itinerary";
import { z } from "zod";
import { airportPickupPointSchema } from "./pickup-point-schema";
import { reservationPriceCents } from "@/lib/booking/admin-price";

export const privateStopsSchema = z.array(z.object({
  destination: z.string().trim().min(1, "Ingresá el alojamiento o la dirección de cada parada.").max(200),
  passengers: z.int32().min(1),
  point: airportPickupPointSchema.nullish()
})).min(1, "Agregá al menos una parada.").refine(stops => privatePassengerCount(stops) <= MAX_STORED_PASSENGERS, "Revisá la cantidad total de pasajeros.");

export type PrivateStop = z.infer<typeof privateStopsSchema>[number];

export const privateTransferSchema = z.object({
  referenceName: z.string().trim().min(2, "Ingresá el nombre de referencia.").max(120).optional(),
  stops: privateStopsSchema,
  itinerary: privateItinerarySchema.optional(),
  flightId: z.string().min(1).optional(),
  totalCents: reservationPriceCents.optional(),
  vehicleId: z.string().min(1).optional(),
  crew: z.array(z.object({ vehicleId: z.string().min(1), driverId: z.string() })).max(24).refine(units => {
    const drivers = units.flatMap(u => u.driverId || []);
    return new Set(units.map(u => u.vehicleId)).size === units.length && new Set(drivers).size === drivers.length;
  }, "No se puede repetir una nave o un chofer en el traslado.").optional()
});

export type PrivateTransfer = z.infer<typeof privateTransferSchema>;

export function privatePassengerCount(stops: readonly { passengers: number }[]) {
  return stops.reduce((total, stop) => total + stop.passengers, 0);
}

export function privateDestination(stops: PrivateStop[]) {
  return stops.map(stop => `${stop.destination} (${stop.passengers} pax)`).join(" · ");
}
