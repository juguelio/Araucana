import { boardForDate, loadBoardRange } from "@/app/admin/salidas-del-dia/board-data";
import { getAccountingReport } from "@/lib/accounting/service";
import { createRangePeriod } from "@/lib/accounting/period";
import { getAirportCoverage } from "@/lib/airport/pickup-zone-settings";
import { getAirportExtras } from "@/lib/airport/extras-settings";
import { getAirportOfficePickup } from "@/lib/airport/office-pickup";
import { airportPickupStart } from "@/lib/airport/pickup-start";
import { butacasParaAeropuerto } from "@/lib/airport/capacity";
import { reliableEstimate, fuentesSinOferta } from "@/lib/airport/data-quality";
import { vueloYaEmpezado } from "@/lib/airport/booking";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { isAdminRole } from "@/lib/auth/roles";
import type { PublicUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { dayRange, localDateKey, shiftDateKey } from "@/lib/operations/day-board";
import { crewVersion } from "./crew";
import type { OfflineCommand } from "./contracts";

type CrewTarget = Extract<OfflineCommand, { kind: "crew" }>["target"];

function projectBoard(data: Awaited<ReturnType<typeof loadBoardRange>>, days: string[]) {
  const revisions = new Map<string, Date>();
  for (const row of data.schedules) {
    revisions.set(row.id, row.updatedAt);
    row.extraUnits.forEach(unit => revisions.set(unit.id, row.updatedAt));
  }
  data.flights.forEach(flight => flight.assignments.forEach(unit => revisions.set(unit.id, unit.updatedAt)));
  data.specialTrips.forEach(trip => trip.assignments.forEach(unit => revisions.set(unit.id, trip.updatedAt)));
  data.chapelcoRoutes.forEach(route => route.chapelcoOperationDays.forEach(day =>
    day.vehicleDuties.forEach(unit => revisions.set(unit.id, unit.updatedAt))));
  return days.map(day => ({
    day,
    rows: boardForDate(data, day).rows.map(row => ({
      key: row.key, serviceId: row.serviceId, area: row.area, title: row.title,
      time: row.atLabel, passengers: row.passengers, capacity: row.capacity,
      units: row.units.map(unit => {
        const target: CrewTarget = row.area === "RUTA" ? unit.unitKind === "EXTRA" ? "regular-unit" : "regular" :
          row.area === "AEROPUERTO" ? "airport" : row.area === "CHAPELCO" ? "chapelco" : "special";
        return { id: unit.id, vehicleId: unit.vehicleId, vehicleName: unit.vehicleName, driverId: unit.driverId,
          driverName: unit.driverName, target, version: crewVersion(unit, revisions.get(unit.id)) };
      })
    }))
  }));
}

type CapacityAlert = {
  key: string; label: string; day: string; missing: number; flightId?: string; version?: string;
  privateReservationId?: string;
  scheduleId?: string;
};

// Armar grupos de reservas completas, como en la hoja del chofer, evita que plazas dispersas
// entre dos naves escondan el faltante de un grupo que viaja junto.
export function unplacedPassengers(groups: readonly number[], capacity: readonly number[]) {
  const remaining = [...capacity].sort((a, b) => b - a);
  let missing = 0;
  for (const group of [...groups].sort((a, b) => b - a)) {
    const vehicle = remaining.findIndex(seats => seats >= group);
    if (vehicle === -1) missing += group;
    else remaining[vehicle] -= group;
  }
  return missing;
}

type AlertReservation = { id: string; passengerCount: number; offlineConfirmedAt: Date | null; scheduleId: string | null;
  airportDetails: { flightId: string | null; isPrivate: boolean } | null };
type AlertFlight = { id: string; number: string; scheduledAt: Date; direction: string; pickupGroupId: string | null; updatedAt: Date;
  assignments: Array<{ vehicleId: string; privateReservationId: string | null; vehicle: { seats: number } }> };

function capacityAlerts(reservations: AlertReservation[], flights: AlertFlight[],
  regular: Awaited<ReturnType<typeof loadBoardRange>>["schedules"]) {
  const alerts: CapacityAlert[] = [];
  const byFlight = new Map<string, AlertReservation[]>();
  const bySchedule = new Map<string, AlertReservation[]>();
  for (const row of reservations) {
    if (row.airportDetails?.flightId) {
      const list = byFlight.get(row.airportDetails.flightId) ?? [];
      list.push(row);
      byFlight.set(row.airportDetails.flightId, list);
    }
    if (row.scheduleId) {
      const list = bySchedule.get(row.scheduleId) ?? [];
      list.push(row);
      bySchedule.set(row.scheduleId, list);
    }
  }
  const tours = new Map<string, AlertFlight[]>();
  for (const flight of flights) {
    const key = flight.pickupGroupId ? `${flight.direction}:${flight.pickupGroupId}` : flight.id;
    const group = tours.get(key) ?? [];
    group.push(flight);
    tours.set(key, group);
    for (const item of byFlight.get(flight.id) ?? []) {
      if (!item.offlineConfirmedAt || !item.airportDetails?.isPrivate) continue;
      const seats = flight.assignments.filter(unit => unit.privateReservationId === item.id)
        .reduce((total, unit) => total + unit.vehicle.seats, 0);
      if (seats < item.passengerCount) alerts.push({
        key: item.id, label: `Traslado privado · ${flight.number}`, day: localDateKey(flight.scheduledAt),
        missing: item.passengerCount - seats, flightId: flight.id, privateReservationId: item.id, version: flight.updatedAt.toISOString()
      });
    }
  }
  for (const [key, members] of tours) {
    const people = members.flatMap(item => byFlight.get(item.id) ?? []).filter(item => !item.airportDetails?.isPrivate);
    if (!people.some(item => item.offlineConfirmedAt)) continue;
    const vehicles = new Map(members.flatMap(item => item.assignments.filter(unit => !unit.privateReservationId)
      .map(unit => [unit.vehicleId, unit.vehicle.seats] as const)));
    const missing = unplacedPassengers(people.map(item => item.passengerCount), [...vehicles.values()]);
    if (!missing) continue;
    const [flight] = members;
    alerts.push({ key, day: localDateKey(flight.scheduledAt), label: members.map(item => item.number).join(" / "),
      missing, flightId: flight.id, version: flight.updatedAt.toISOString() });
  }
  for (const schedule of regular) {
    const people = bySchedule.get(schedule.id) ?? [];
    if (!people.some(item => item.offlineConfirmedAt)) continue;
    const capacity = [schedule.vehicle, ...schedule.extraUnits.map(item => item.vehicle)].flatMap(item => item ? [item._count.seats] : []);
    const missing = Math.max(0, people.reduce((count, row) => count + row.passengerCount, 0) - capacity.reduce((a, b) => a + b, 0));
    if (missing) alerts.push({ key: schedule.id, day: localDateKey(schedule.departureAt),
      label: `${schedule.route.from} → ${schedule.route.to}`, missing, scheduleId: schedule.id, version: schedule.updatedAt.toISOString() });
  }
  return alerts;
}

async function readCash(today: string) {
  const report = await getAccountingReport({ period: createRangePeriod(shiftDateKey(today, -7), today), cashView: "detail" });
  return [
    ...report.incomes.filter(item => item.source !== "reservation" || item.paymentStatus === "APPROVED").map(item => ({
      id: item.id, kind: "payment" as const, day: item.source === "special-trip" ? item.occurredAt.toISOString().slice(0, 10) : localDateKey(item.occurredAt),
      amountCents: item.amountCents, currency: item.currency, method: item.method ?? null, label: item.description
    })),
    ...report.expenses.filter(item => !item.voidedAt).map(item => ({
      id: item.id, kind: "expense" as const, day: item.occurredAt.toISOString().slice(0, 10),
      amountCents: item.amountCents, currency: item.currency, method: item.method, label: item.vendor || item.category
    }))
  ];
}

export async function readOfflineSnapshot(user: PublicUser, expiresAt: Date) {
  const now = new Date();
  const today = localDateKey(now);
  const readyThrough = shiftDateKey(today, 7);
  const days = Array.from({ length: 8 }, (_, index) => shiftDateKey(today, index));
  const { from } = dayRange(today);
  const { to } = dayRange(readyThrough);
  const future = dayRange(shiftDateKey(today, 90)).to;
  const [board, schedules, flights, reservations, vehicles, drivers, coverage, extras, office, airportFares, cash] = await Promise.all([
    loadBoardRange(today, readyThrough),
    prisma.schedule.findMany({
      where: { departureAt: { gte: from, lt: future }, status: "OPEN", route: { isActive: true, bookingMode: "SEATED" } },
      select: { id: true, departureAt: true, route: { select: { id: true, bookingMode: true, from: true, to: true, priceCents: true, currency: true, stops: true } } },
      orderBy: { departureAt: "asc" }
    }),
    prisma.flight.findMany({
      where: { scheduledAt: { gte: from, lt: future }, number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] } },
      select: { id: true, number: true, direction: true, status: true, scheduledAt: true, estimatedAt: true, source: true,
        pickupStartOverrideAt: true, pickupStartInitialAt: true, pickupGroupId: true, lastCheckedAt: true, updatedAt: true, notes: true },
      orderBy: { scheduledAt: "asc" }
    }),
    prisma.reservation.findMany({
      where: { status: { not: "CANCELLED" }, OR: [
        { schedule: { departureAt: { gte: from, lt: to } } },
        { airportDetails: { OR: [{ serviceDate: { gte: from, lt: to } }, { flight: { estimatedAt: { gte: from, lt: to } } }] } },
        { chapelcoDetails: { serviceDate: { gte: new Date(today), lte: new Date(readyThrough) } } }
      ] },
      select: { id: true, shortCode: true, scheduleId: true, passengerCount: true, offlineConfirmedAt: true, totalCents: true,
        bookingMode: true, currency: true, status: true, createdAt: true,
        passenger: { select: { firstName: true, lastName: true, phone: true } },
        payment: { select: { status: true } },
        schedule: { select: { departureAt: true, route: { select: { from: true, to: true } } } },
        airportDetails: { select: { flightId: true, flightNumber: true, isPrivate: true, direction: true,
          pickupAddress: true, offlinePickupPending: true, updatedAt: true, serviceDate: true, assignmentId: true, routePosition: true } },
        chapelcoDetails: { select: { serviceDate: true, pickupName: true } }
      }, orderBy: { createdAt: "asc" }
    }),
    prisma.vehicle.findMany({ where: { isActive: true, kind: { not: "UTILITARIO" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { isActive: true, role: "DRIVER" }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }),
    getAirportCoverage(), getAirportExtras(), getAirportOfficePickup(),
    prisma.travelRoute.findMany({ where: { bookingMode: "AIRPORT", isActive: true }, orderBy: { createdAt: "asc" },
      select: { specialType: true, priceCents: true, currency: true } }),
    isAdminRole(user.role) ? readCash(today) : Promise.resolve([])
  ]);
  const cashTrips = isAdminRole(user.role) ? await prisma.specialTrip.findMany({
    where: { id: { in: board.specialTrips.map(trip => trip.id) }, status: { not: "CANCELLED" }, billingMode: { not: "INCLUDED" } },
    select: { id: true, client: true, totalCents: true, currency: true }
  }) : [];
  const alertFlights = board.flights.map(flight => ({
    ...flight, assignments: flight.assignments.map(unit => ({ vehicleId: unit.vehicleId,
      privateReservationId: unit.privateReservationId, vehicle: { seats: butacasParaAeropuerto(unit.vehicle._count.seats) } }))
  }));
  return {
    actor: { id: user.id, name: user.name ?? user.email, admin: isAdminRole(user.role) },
    today, readyThrough, savedAt: now.toISOString(), expiresAt: expiresAt.toISOString(),
    flights: flights.map(flight => ({ id: flight.id, number: flight.number, direction: flight.direction,
      scheduledAt: flight.scheduledAt.toISOString(), estimatedAt: reliableEstimate(flight) ? flight.estimatedAt?.toISOString() : undefined,
      pickupAt: airportPickupStart(flight)?.toISOString(), status: flight.status, day: localDateKey(flight.scheduledAt),
      version: flight.updatedAt.toISOString(), notes: flight.notes, pickupGroupId: flight.pickupGroupId,
      lastChecked: flight.lastCheckedAt?.toISOString(), bookable: !fuentesSinOferta.includes(flight.source) &&
        !["CANCELLED", "DIVERTED", "LANDED"].includes(flight.status) && !vueloYaEmpezado(flight, now) })),
    schedules: schedules.map(schedule => ({ ...schedule, departureAt: schedule.departureAt.toISOString() })),
    reservations: reservations.map(row => ({
      id: row.id, scheduleId: row.scheduleId, code: row.shortCode, name: `${row.passenger.firstName} ${row.passenger.lastName}`.trim(),
      phone: row.passenger.phone, size: row.passengerCount, airport: row.airportDetails && { ...row.airportDetails,
        updatedAt: row.airportDetails.updatedAt.toISOString(), serviceDate: localDateKey(row.airportDetails.serviceDate) },
      day: row.schedule ? localDateKey(row.schedule.departureAt) : row.airportDetails ? localDateKey(row.airportDetails.serviceDate) :
        row.chapelcoDetails?.serviceDate.toISOString().slice(0, 10) ?? localDateKey(row.createdAt),
      label: row.schedule ? `${row.schedule.route.from} → ${row.schedule.route.to}` : row.airportDetails?.flightNumber ?? "Chapelco",
      amountCents: row.totalCents, currency: row.currency, bookingMode: row.bookingMode, status: row.status, paymentStatus: row.payment?.status ?? null
    })),
    board: projectBoard(board, days),
    airportFleet: board.flights.map(flight => ({
      id: flight.id, pickupGroupId: flight.pickupGroupId, direction: flight.direction,
      units: flight.assignments.map(unit => ({ id: unit.id, name: unit.vehicle.name, privateReservationId: unit.privateReservationId }))
    })),
    alerts: capacityAlerts(reservations, alertFlights, board.schedules),
    vehicles, drivers: drivers.map(driver => ({ id: driver.id, name: driver.name ?? driver.email })),
    coverage, extras, office, airportFares, cash, cashTrips
  };
}

export type OfflineSnapshot = Awaited<ReturnType<typeof readOfflineSnapshot>>;
