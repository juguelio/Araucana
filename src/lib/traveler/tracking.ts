import type { Prisma, TravelerAccount } from "@prisma/client";
import { getAirportServiceOrderBlocks } from "@/lib/airport/service-order-data";
import { noSeOfrece } from "@/lib/airport/offered-flights";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { cierreDelTraslado } from "@/lib/driver/servicios-consulta";

type Target = { vehicleId: string; driverIds: string[]; servicioId: string };
const lead = 30 * 60_000;

export async function airportTarget(id: string, flight: {
  id: string; scheduledAt: Date; number: string; source: string; status: string
}, now: Date, db: Prisma.TransactionClient = prisma): Promise<Target | null> {
  if (Math.abs(+flight.scheduledAt - +now) > 2 * 86400000 || flight.source === "RETIRADO" ||
      ["CANCELLED", "DIVERTED"].includes(flight.status) || noSeOfrece(flight.number)) return null;
  const { blocks } = await getAirportServiceOrderBlocks(argentinaDateKey(flight.scheduledAt), flight.id,
    { soloVuelosOperativos: true, soloRecorrido: true }, db);
  const matches = blocks.filter(block => block.passengers.some(p => p.reservationId === id));
  if (matches.length !== 1) return null;
  const [block] = matches;
  const unit = block.vehicle;
  if (!unit?.driverId || +block.operationAt - lead > +now ||
      +cierreDelTraslado(block.operationAt, block.direction, block.flightAt) <= +now) return null;
  return { vehicleId: unit.vehicleId, driverIds: [unit.driverId], servicioId: "orden-" + block.key };
}

export async function specialTripsForTracking(account: TravelerAccount, now: Date, id?: string) {
  if (!account.hostedEmail) return [];
  const active = { startsAt: { lte: new Date(+now + lead) }, endsAt: { gt: now } };
  const trips = await prisma.specialTrip.findMany({
    where: { id, contact: { equals: account.email, mode: "insensitive" }, status: "CONFIRMED", assignments: { some: active } },
    select: { id: true, contact: true, destinationSearch: true, assignments: {
      where: active, select: { id: true, vehicleId: true, driverId: true, coDriverId: true }
    } }
  });
  return trips.flatMap(trip => {
    if (trip.contact?.toLowerCase() !== account.email || trip.assignments.length !== 1) return [];
    const [unit] = trip.assignments;
    const driverIds = [unit.driverId, unit.coDriverId].filter((s): s is string => Boolean(s));
    return driverIds.length ? [{ id: trip.id, destination: trip.destinationSearch,
      target: { vehicleId: unit.vehicleId, driverIds, servicioId: "especial-" + unit.id } }] : [];
  });
}

export async function recentPosition(target: Target | null, now: Date) {
  if (!target) return null;
  const point = await prisma.driverVehicleLocation.findFirst({
    where: { vehicleId: target.vehicleId, vehicle: { isActive: true }, driverId: { in: target.driverIds },
      servicioId: target.servicioId, recordedAt: { gte: new Date(+now - 90000), lte: now } },
    select: { latitude: true, longitude: true, recordedAt: true }, orderBy: { recordedAt: "desc" }
  });
  return point ? { lat: point.latitude, lng: point.longitude, at: point.recordedAt } : null;
}
