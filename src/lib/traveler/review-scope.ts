import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { airportCrewForReviews, rideContext, rideFields } from "./review-crew";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { camposHorarioDeVuelo } from "@/lib/airport/effective-time";
import { reviewFields } from "./reviews";
import { rideEnd } from "./survey-invitations";

export type ReviewScope = { kind: "chofer" | "nave" | "pasajero" | "agencia"; id: string };

export function readReviewScope(kind?: string, id?: string): ReviewScope | undefined {
  if ((kind === "chofer" || kind === "nave" || kind === "pasajero" || kind === "agencia") && typeof id === "string" && id.length && id.length <= 300) return { kind, id };
}

function customerBookings(scope: ReviewScope): Prisma.ReservationWhereInput {
  return scope.kind === "agencia" ? { referredBy: scope.id } : { passenger: profile(scope.id) };
}

const profile = (id: string) => ({ OR: [{ id }, { crmProfileId: id }] });

export async function customerTravelHistory(scope: ReviewScope) {
  const rides = await prisma.reservation.findMany({
    where: { ...customerBookings(scope), status: "CONFIRMED" },
    select: { serviceRating: true, review: { select: { id: true } }, schedule: { select: { departureAt: true, arrivalAt: true } },
      airportDetails: { select: { direction: true, arrivalCompletedAt: true, serviceDate: true, flight: { select: camposHorarioDeVuelo } } },
      chapelcoDetails: { select: { serviceDate: true } } }
  });
  const now = new Date();
  const outings = scope.kind === "pasajero" ? await prisma.excursionBooking.findMany({
    where: { passenger: profile(scope.id), status: "CONFIRMED", departureAt: { lt: new Date(argentinaDateKey(now) + "T00:00:00-03:00") } },
    select: { serviceRating: true, review: { select: { id: true } } }
  }) : [];
  const completed = [...rides.filter(ride => rideEnd(ride) <= +now), ...outings];
  const legacy = completed.flatMap(row => !row.review && row.serviceRating !== null ? [row.serviceRating] : []);
  return { completed: completed.length, legacyCount: legacy.length, legacyPoints: legacy.reduce((sum, n) => sum + n, 0) };
}

export async function reviewWhere(scope: ReviewScope): Promise<Prisma.TripReviewWhereInput> {
  if (scope.kind === "agencia") return { reservation: customerBookings(scope) };
  if (scope.kind === "pasajero") return { OR: [
    { reservation: customerBookings(scope) }, { excursionBooking: { passenger: profile(scope.id) } }
  ] };

  const unit = scope.kind === "chofer" ? { driverId: scope.id } : { vehicleId: scope.id };
  const excursion = scope.kind === "chofer" ? { operatingDriverId: scope.id } : { operatingVehicleId: scope.id };
  // Una vuelta puede reunir vuelos con distintas asignaciones. La orden decide en qué nave fue cada reserva.
  const groups = await prisma.flight.findMany({ where: { assignments: { some: unit }, pickupGroupId: { not: null } },
    select: { pickupGroupId: true }, distinct: ["pickupGroupId"] });
  const candidates = await prisma.reservation.findMany({ where: { review: { isNot: null }, OR: [
    { schedule: { OR: [unit, { extraUnits: { some: unit } }] } },
    { chapelcoStops: { some: { run: { vehicleDuty: unit } } } },
    { airportDetails: { assignment: unit } },
    { airportDetails: { flight: { OR: [{ assignments: { some: unit } },
      { pickupGroupId: { in: groups.flatMap(g => g.pickupGroupId ? [g.pickupGroupId] : []) } }] } } }
  ] }, select: rideFields });
  const airport = await airportCrewForReviews(candidates);
  const key = scope.kind === "chofer" ? "driverId" : "vehicleId";
  const ids = candidates.filter(ride => rideContext(ride, airport.get(ride.id) ?? []).crew.some(line => line[key] === scope.id)).map(ride => ride.id);
  return { OR: [{ reservationId: { in: ids } }, { excursionBooking: excursion }] };
}

export function summaryFields(kind: ReviewScope["kind"]) {
  return reviewFields.filter(({ key }) => kind === "chofer" ? key === "driver" :
    kind === "nave" ? key === "vehicle" || key === "cleanliness" : true);
}

export async function reviewScopeName(scope: ReviewScope) {
  switch (scope.kind) {
    case "agencia": return scope.id;
    case "chofer": {
      const driver = await prisma.user.findFirst({ where: { id: scope.id, role: "DRIVER" }, select: { name: true, email: true } });
      return driver?.name || driver?.email;
    }
    case "nave": {
      const vehicle = await prisma.vehicle.findUnique({ where: { id: scope.id }, select: { name: true, internalNumber: true } });
      return vehicle && [vehicle.name, vehicle.internalNumber && "Interno " + vehicle.internalNumber].filter(Boolean).join(" · ");
    }
    case "pasajero": {
      const passenger = await prisma.passenger.findUnique({ where: { id: scope.id }, select: { firstName: true, lastName: true } });
      return passenger && passenger.firstName + " " + passenger.lastName;
    }
  }
}
