import type { Prisma, TravelerAccount } from "@prisma/client";
import { reviewSelect, type ReviewDetails } from "./reviews";
import { airportTarget } from "./tracking";
import { comprobanteDe, boletoPath } from "@/lib/booking/comprobante";
import { lugarDeTerminal } from "@/lib/booking/terminals";
import { prisma } from "@/lib/db/prisma";
import { argentinaDateKey, travelDayKey } from "@/lib/booking/admin-filters";
import { formatShortCode, isPrivateReservationCode } from "@/lib/booking/codes";
import {
  camposHorarioDeVuelo,
  horaEfectivaDelVuelo,
  horarioVisibleDelVuelo
} from "@/lib/airport/effective-time";

export const support = "https://wa.me/5492944649049";
export type TripKind = "traslado" | "excursion";
export type CustomerTrip = {
  id: string;
  kind: TripKind;
  service: string;
  title: string;
  reference: string;
  day: string | null;
  time: string;
  sortTime: number;
  status: string;
  places: number;
  endedAt?: number;
  total: number;
  currency: string;
  rating: number | null;
  review: ReviewDetails | null;
  offer: { id: string; percent: number; expiresAt: Date; coupon: string | null; redeemedBookingId: string | null } | null;
  href?: string;
  tickets?: { displayNumber: string; status: string }[];
  ticketHref?: string;
  boarding?: string;
  arrival?: string;
  locationWindow: boolean;
  canCancelOnline?: boolean;
};
const offerFields = { id: true, recipientEmail: true, percent: true, expiresAt: true, coupon: true, redeemedBookingId: true } as const;
const hour = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Salta",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

export async function passengerIds(email: string, db: Prisma.TransactionClient = prisma) {
  // Igualdad literal: un guion bajo en el correo nunca es un comodín de búsqueda.
  const rows = await db.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Passenger" WHERE lower(btrim(email)) = ${email}`;
  return rows.map((r) => r.id);
}

export async function customerTrips(
  account: TravelerAccount,
  filter?: { kind: TripKind; id: string },
  db: Prisma.TransactionClient = prisma
) {
  const ids = await passengerIds(account.email, db);
  const where = { passengerId: { in: ids }, id: filter?.id };
  const [rides, outings] = await Promise.all([
    filter?.kind === "excursion"
      ? []
      : db.reservation.findMany({
          where: {
            ...where,
            ...(!account.hostedEmail && { travelerClaims: { some: { googleSub: account.googleSub } } })
          },
          select: {
            id: true,
            code: true,
            shortCode: true,
            serviceRating: true,
            surveyOffer: { select: offerFields },
            review: { select: reviewSelect },
            status: true,
            totalCents: true,
            currency: true,
            passengerCount: true,
            bookingMode: true,
            serviceTickets: { select: { displayNumber: true, status: true }, orderBy: { passengerIndex: "asc" } },
            boardingStop: true,
            dropoffStop: true,
            route: { select: { from: true, to: true } },
            schedule: {
              select: {
                route: { select: { from: true, to: true } },
                departureAt: true,
                arrivalAt: true
              }
            },
            airportDetails: {
              select: {
                direction: true,
                arrivalCompletedAt: true,
                flightNumber: true,
                serviceDate: true,
                flight: { select: { ...camposHorarioDeVuelo, id: true, number: true, status: true } }
              }
            },
            chapelcoDetails: { select: { serviceDate: true, ascentSlot: true } }
          }
        }),
    filter?.kind === "traslado"
      ? []
      : db.excursionBooking.findMany({
          where: { id: filter?.id, OR: [
            { onlineTravelerId: account.googleSub },
            ...(account.hostedEmail ? [{ onlineTravelerId: null, passengerId: { in: ids } }] : [])
          ] },
          select: {
            id: true,
            onlineTravelerId: true,
            shortCode: true,
            status: true,
            serviceRating: true,
            surveyOffer: { select: offerFields },
            review: { select: reviewSelect },
            totalCents: true,
            currency: true,
            passengerCount: true,
            departureAt: true,
            excursion: { select: { name: true } }
          }
        })
  ]);
  const now = new Date();
  const trips: CustomerTrip[] = await Promise.all(rides.map(async (r): Promise<CustomerTrip> => {
    const a = r.airportDetails,
      c = r.chapelcoDetails,
      s = r.schedule;
    const at = a?.flight ? horaEfectivaDelVuelo(a.flight) : s?.departureAt;
    const day = travelDayKey(c?.serviceDate, at ?? a?.serviceDate);
    const time = a?.flight
      ? "Vuelo " + a.flightNumber + " · " + horarioVisibleDelVuelo(a.flight, { indicarEstimada: true })
      : c
        ? "Ascenso " + c.ascentSlot
        : at
          ? hour.format(at)
          : (a?.flightNumber ?? "");
    const publicService = comprobanteDe(r.bookingMode) === "boleto";
    const itinerary = r.route ?? s?.route;
    const route = [r.boardingStop || itinerary?.from, r.dropoffStop || itinerary?.to]
      .filter(Boolean)
      .join(" → ");
    return {
      id: r.id,
      kind: "traslado",
      service: publicService ? "Servicio público" : r.bookingMode === "AIRPORT" ? "Aeropuerto" : r.bookingMode === "CHAPELCO" ? "Cerro Chapelco" : "Traslado",
      title: a
        ? a.direction === "ARRIVAL"
          ? "Desde el aeropuerto Chapelco"
          : "Al aeropuerto Chapelco"
        : route || "Traslado",
      reference: formatShortCode(r.shortCode),
      status: r.status,
      day,
      time,
      sortTime: at?.getTime() ?? 0,
      endedAt: a?.direction === "ARRIVAL" && a.arrivalCompletedAt ? +a.arrivalCompletedAt : !a && !c && s ? +s.arrivalAt : undefined,
      places: r.passengerCount,
      total: r.totalCents,
      currency: r.currency,
      rating: r.serviceRating,
      review: r.review,
      offer: r.surveyOffer?.recipientEmail === account.email ? r.surveyOffer : null,
      href: isPrivateReservationCode(r.code) ? "/reservas/" + r.code : undefined,
      tickets: publicService ? r.serviceTickets : undefined,
      ticketHref: publicService && r.serviceTickets.length ? boletoPath(r.code) : undefined,
      boarding: publicService ? lugarDeTerminal(r.boardingStop || itinerary?.from) : undefined,
      arrival: publicService ? lugarDeTerminal(r.dropoffStop || itinerary?.to) : undefined,
      locationWindow: !a?.arrivalCompletedAt && r.bookingMode === "AIRPORT" && r.status === "CONFIRMED" && !!a?.flight &&
        !!await airportTarget(r.id, a.flight, now, db)
    };
  }));
  for (const e of outings)
    trips.push({
      id: e.id,
      kind: "excursion",
      service: "Excursión",
      title: e.excursion.name,
      reference: formatShortCode(e.shortCode),
      day: argentinaDateKey(e.departureAt),
      time: hour.format(e.departureAt),
      sortTime: +e.departureAt,
      status: e.status,
      places: e.passengerCount,
      total: e.totalCents,
      currency: e.currency,
      rating: e.serviceRating,
      review: e.review,
      offer: e.surveyOffer?.recipientEmail === account.email ? e.surveyOffer : null,
      locationWindow: false,
      canCancelOnline: e.onlineTravelerId === account.googleSub && e.status === "PENDING_PAYMENT" && e.departureAt > now
    });
  return trips.sort(
    (a, b) =>
      (a.day ?? "9999").localeCompare(b.day ?? "9999") || a.sortTime - b.sortTime || a.id.localeCompare(b.id)
  );
}

export function isPast(trip: CustomerTrip, today: string) {
  return trip.endedAt !== undefined ? trip.endedAt <= Date.now() : Boolean(trip.day && trip.day < today);
}

export function canRate(trip: CustomerTrip, today: string) {
  return trip.status === "CONFIRMED" && isPast(trip, today);
}
