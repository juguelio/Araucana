import type { Prisma } from "@prisma/client";
import { argentinaDateKey, formatTravelDay, travelDayKey } from "@/lib/booking/admin-filters";
import { vehicleLabel } from "@/lib/booking/schedule-vehicle";
import { prisma } from "@/lib/db/prisma";
import { getAirportServiceOrderBlocks } from "@/lib/airport/service-order-data";

export const driverFields = { id: true, name: true, email: true } as const;
export const vehicleFields = { id: true, name: true, internalNumber: true, licensePlate: true } as const;
const assigned = { driver: { select: driverFields }, vehicle: { select: vehicleFields } } as const;
export const rideFields = {
  id: true, boardingStop: true, dropoffStop: true, route: { select: { from: true, to: true } },
  seat: { select: { vehicleId: true } },
  schedule: { select: { ...assigned, departureAt: true, extraUnits: { select: assigned } } },
  airportDetails: { select: { direction: true, serviceDate: true, flightNumber: true,
    flight: { select: { scheduledAt: true } }, assignment: { select: assigned } } },
  chapelcoDetails: { select: { serviceDate: true, ascentSlot: true } },
  chapelcoStops: {
    where: { status: { not: "NO_SHOW" }, run: { status: { not: "CANCELLED" }, operationDay: { status: { not: "CANCELLED" } } } },
    select: { run: { select: { id: true, direction: true, sequence: true, vehicleDuty: { select: assigned } } } },
    orderBy: { run: { sequence: "asc" } }
  }
} satisfies Prisma.ReservationSelect;
export type Ride = Prisma.ReservationGetPayload<{select: typeof rideFields}>;
export type Driver = Prisma.UserGetPayload<{select: typeof driverFields}>;
export type Vehicle = Prisma.VehicleGetPayload<{select: typeof vehicleFields}>;
type Unit = { driver: Driver | null; vehicle: Vehicle | null };
export type CrewLine = { source: string; driverId: string | null; vehicleId: string | null; driver: string | null; vehicle: string | null };

const hours = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hour12: false });
export const tripTime = (date: Date) => formatTravelDay(argentinaDateKey(date)) + " · " + hours.format(date);
export function crewLine(source: string, unit: Unit): CrewLine {
  return { source, driverId: unit.driver?.id ?? null, vehicleId: unit.vehicle?.id ?? null, driver: unit.driver && (unit.driver.name || unit.driver.email), vehicle: unit.vehicle && vehicleLabel(unit.vehicle) };
}

export function rideContext(ride: Ride, order: CrewLine[]) {
  const airport = ride.airportDetails;
  if (airport) return {
    title: (airport.direction === "ARRIVAL" ? "Desde el aeropuerto" : "Al aeropuerto") + " · " + airport.flightNumber,
    when: airport.flight ? tripTime(airport.flight.scheduledAt) + " (vuelo)" : formatTravelDay(argentinaDateKey(airport.serviceDate)),
    crew: order.length ? order : airport.assignment ? [crewLine("Asignación de la reserva", airport.assignment)] : []
  };
  const chapelco = ride.chapelcoDetails;
  if (chapelco) {
    const runs = new Map(ride.chapelcoStops.map(({ run }) => [run.id, run]));
    return { title: "Cerro Chapelco", when: formatTravelDay(travelDayKey(chapelco.serviceDate, null)) + " · Ascenso " + chapelco.ascentSlot,
      crew: [...runs.values()].sort((a,b) => Number(b.direction === "UP") - Number(a.direction === "UP") || a.sequence - b.sequence)
        .map(run => crewLine(run.direction === "UP" ? "Subida" : "Bajada", run.vehicleDuty)) };
  }
  const from = ride.boardingStop || ride.route?.from;
  const to = ride.dropoffStop || ride.route?.to;
  const schedule = ride.schedule;
  const title = [from, to].filter(Boolean).join(" → ") || "Traslado";
  const when = schedule ? tripTime(schedule.departureAt) : "Fecha del viaje sin registrar";
  if (!schedule) return { title, when, crew: [] };
  const units = [schedule, ...schedule.extraUnits];
  const chosen = ride.seat ? units.find(unit => unit.vehicle?.id === ride.seat?.vehicleId) : units.length === 1 ? schedule : null;
  const crew = chosen ? [crewLine(units.length > 1 ? "Unidad del asiento registrado" : "Asignación de la salida", chosen)] : [];
  return { title, when, crew, missing: units.length > 1 ? "Salida con varias unidades · sin identificar para esta reserva" : undefined };
}

export async function airportCrewForReviews(rides: Ride[]) {
  const days = new Set(rides.flatMap(r => r.airportDetails ? [argentinaDateKey(r.airportDetails.serviceDate)] : []));
  const orders = [];
  for (const day of days) {
    orders.push(await getAirportServiceOrderBlocks(day, null, { soloRecorrido: true, incluirVacias: false }));
  }
  const reservationIds = new Set(rides.map(r => r.id));
  const matchingBlocks = orders.flatMap(o => o.blocks).filter(b => b.vehicle && b.passengers.some(p => p.reservationId && reservationIds.has(p.reservationId)));
  const assignmentIds = [...new Set(matchingBlocks.map(b => b.vehicle!.assignmentId))];
  const assignments = assignmentIds.length ? await prisma.airportVehicleAssignment.findMany({
    where: { id: { in: assignmentIds } }, select: { id: true, driver: { select: driverFields }, vehicle: { select: vehicleFields } }
  }) : [];
  const byId = new Map(assignments.map(a => [a.id, a]));
  const airportCrew = new Map<string, CrewLine[]>();
  for (const block of matchingBlocks) {
    const assignment = byId.get(block.vehicle!.assignmentId);
    if (!assignment) continue;
    for (const id of new Set(block.passengers.map(p => p.reservationId))) {
      if (!id || !reservationIds.has(id)) continue;
      const lines = airportCrew.get(id) ?? [];
      lines.push(crewLine("Orden de servicio", assignment));
      airportCrew.set(id, lines);
    }
  }
  return airportCrew;
}
