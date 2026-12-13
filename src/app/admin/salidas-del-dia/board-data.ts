import { prisma } from "@/lib/db/prisma";
import { butacasParaAeropuerto, pasajerosOcupados } from "@/lib/airport/booking";
import { AIRPORT_PICKUP_LEAD_MINUTES, AIRPORT_PICKUP_ROUNDING_MARGIN_MS, airportPickupStart } from "@/lib/airport/pickup-start";
import { horaEfectivaDelVuelo } from "@/lib/airport/effective-time";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { CHAPELCO_BOOKING_MODE, chapelcoActiveReservationStatuses } from "@/lib/chapelco/constants";
import { diaDelViaje, etiquetaRango, ultimoDia, vigenteEn, whereSolapa } from "@/lib/special-trips/rango";
import { salidaProgramada } from "@/lib/special-trips/dia";
import { buildDayBoard, dayRange } from "@/lib/operations/day-board";

const seatsOf = (vehicle: { _count: { seats: number } }) => vehicle._count.seats;
export const VEHICLE_SELECT = { id: true, name: true, _count: { select: { seats: true } } } as const;
export const DRIVER_SELECT = { id: true, name: true, email: true } as const;

export async function loadBoardRange(first: string, last: string) {
  const { from } = dayRange(first);
  const { to } = dayRange(last);
  const serviceDate = { gte: new Date(first), lt: new Date(Date.parse(last) + 86_400_000) };
  const [schedules, flights, chapelcoRoutes, specialTrips] = await Promise.all([
    prisma.schedule.findMany({
      where: { departureAt: { gte: from, lt: to } },
      orderBy: { departureAt: "asc" },
      include: {
        route: { select: { from: true, to: true, bookingMode: true, isActive: true } },
        vehicle: { select: VEHICLE_SELECT },
        driver: { select: DRIVER_SELECT },
        extraUnits: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { vehicle: { select: VEHICLE_SELECT }, driver: { select: DRIVER_SELECT } } },
        reservations: { where: { status: { notIn: ["CANCELLED"] } }, select: { passengerCount: true } },
        _count: { select: { reservations: true } }
      }
    }),
    prisma.flight.findMany({
      where: {
        OR: [
          { scheduledAt: { gte: from, lt: new Date(+to + AIRPORT_PICKUP_LEAD_MINUTES * 60_000) } },
          { estimatedAt: { gte: from, lt: to } },
          { pickupStartOverrideAt: { gte: from, lt: to } },
          { pickupStartInitialAt: { gte: new Date(+from - AIRPORT_PICKUP_ROUNDING_MARGIN_MS), lt: to } }
        ],
        source: { not: "RETIRADO" }, number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] }
      },
      orderBy: { scheduledAt: "asc" },
      include: {
        reservations: { select: { reservation: { select: { passengerCount: true, status: true } } } },
        assignments: { orderBy: { createdAt: "asc" }, include: { vehicle: { select: VEHICLE_SELECT }, driver: { select: DRIVER_SELECT } } }
      }
    }),
    prisma.travelRoute.findMany({
      where: { bookingMode: CHAPELCO_BOOKING_MODE, specialType: "CHAPELCO" },
      select: {
        id: true,
        chapelcoOperationDays: {
          where: { serviceDate },
          include: { vehicleDuties: { where: { status: "ACTIVE" }, include: { vehicle: { select: { id: true, name: true } }, driver: { select: DRIVER_SELECT } } } }
        },
        directReservations: {
          where: { bookingMode: CHAPELCO_BOOKING_MODE, status: { in: [...chapelcoActiveReservationStatuses] }, chapelcoDetails: { serviceDate } },
          select: { passengerCount: true, chapelcoDetails: { select: { serviceDate: true, ascentSlot: true } } }
        }
      }
    }),
    // Viajes especiales del día: los que salen, los que están afuera (varios días) y los que tienen una
    // nave ocupada este día aunque se hayan cargado con una sola fecha.
    prisma.specialTrip.findMany({
      where: { AND: [{ status: { not: "CANCELLED" } }, { OR: [whereSolapa(serviceDate.gte, serviceDate.lt), { assignments: { some: { startsAt: { lt: to }, endsAt: { gt: from } } } }] }] },
      select: { id: true, serviceDate: true, endDate: true, client: true, legs: true, status: true, passengers: true, updatedAt: true, assignments: { orderBy: { startsAt: "asc" }, include: { vehicle: { select: VEHICLE_SELECT }, driver: { select: DRIVER_SELECT } } } }
    }),
  ]);
  return { schedules, flights, chapelcoRoutes, specialTrips };
}

export function boardForDate(data: Awaited<ReturnType<typeof loadBoardRange>>, dateKey: string) {
  const { from, to } = dayRange(dateKey);
  const serviceDate = new Date(dateKey);
  return buildDayBoard({
    dateKey,
    schedules: data.schedules.filter(schedule => schedule.departureAt >= from && schedule.departureAt < to).map((schedule) => ({
      id: schedule.id,
      routeId: schedule.routeId,
      from: schedule.route.from,
      to: schedule.route.to,
      departureAt: schedule.departureAt,
      status: schedule.status,
      passengers: schedule.reservations.reduce((sum, reservation) => sum + reservation.passengerCount, 0),
      reservations: schedule._count.reservations,
      vehicle: schedule.vehicle && { id: schedule.vehicle.id, name: schedule.vehicle.name, seats: seatsOf(schedule.vehicle) },
      driver: schedule.driver,
      extraUnits: schedule.extraUnits.map((unit) => ({
        id: unit.id,
        vehicle: { id: unit.vehicle.id, name: unit.vehicle.name, seats: seatsOf(unit.vehicle) },
        driver: unit.driver
      }))
    })),
    flights: data.flights.filter(flight => {
      const salida = airportPickupStart(flight) ?? horaEfectivaDelVuelo(flight);
      return salida >= from && salida < to;
    }).map((flight) => ({
      id: flight.id,
      number: flight.number,
      direction: flight.direction,
      scheduledAt: flight.scheduledAt,
      estimatedAt: flight.estimatedAt,
      pickupStart: airportPickupStart(flight),
      source: flight.source,
      status: flight.status,
      passengers: pasajerosOcupados(flight.reservations.map((detail) => detail.reservation)),
      units: flight.assignments.map((assignment) => ({
        id: assignment.id,
        // Aeropuerto: las unidades de menos de 26 butacas venden 4 menos (equipaje).
        vehicle: { id: assignment.vehicle.id, name: assignment.vehicle.name, seats: butacasParaAeropuerto(seatsOf(assignment.vehicle)) },
        driver: assignment.driver
      }))
    })),
    chapelco: data.chapelcoRoutes.map((route) => {
      const day = route.chapelcoOperationDays.find(day => +day.serviceDate === +serviceDate) ?? null;
      const reservations = route.directReservations.filter(r => r.chapelcoDetails?.serviceDate.getTime() === +serviceDate);
      const slots = reservations.map((reservation) => reservation.chapelcoDetails?.ascentSlot).filter((slot): slot is string => !!slot).sort();
      return {
        operationDayId: day?.id ?? null,
        routeId: route.id,
        dateKey,
        status: day?.status ?? "OPEN",
        passengers: reservations.reduce((sum, reservation) => sum + reservation.passengerCount, 0),
        firstAscent: slots[0] ? new Date(`${dateKey}T${slots[0]}:00-03:00`) : null,
        units: (day?.vehicleDuties ?? []).map((duty) => ({ id: duty.id, capacity: duty.capacity, vehicle: duty.vehicle, driver: duty.driver }))
      };
    }),
    specialTrips: data.specialTrips.filter(trip => vigenteEn(trip, serviceDate) ||
      trip.assignments.some(unit => unit.startsAt < to && unit.endsAt > from)).map((trip) => {
      const day = diaDelViaje(trip, serviceDate);
      return {
        id: trip.id,
        client: trip.client,
        passengers: trip.passengers,
        status: trip.status,
        firstLegAt: salidaProgramada(trip.legs, dateKey),
        day: day ? { number: day.numero, total: day.total, returnLabel: etiquetaRango({ serviceDate: ultimoDia(trip) }, serviceDate) } : null,
        continuing: day ? !day.primero : trip.serviceDate.toISOString().slice(0, 10) !== dateKey,
        units: trip.assignments.map((assignment) => ({
          id: assignment.id,
          startsAt: assignment.startsAt,
          endsAt: assignment.endsAt,
          vehicle: { id: assignment.vehicle.id, name: assignment.vehicle.name, seats: seatsOf(assignment.vehicle) },
          driver: assignment.driver
        }))
      };
    })
  });
}
