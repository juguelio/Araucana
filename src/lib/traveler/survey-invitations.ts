import type { Prisma, SurveyOffer } from "@prisma/client";
import { camposHorarioDeVuelo, horaEfectivaDelVuelo, type HorarioDeVuelo } from "@/lib/airport/effective-time";
import { argentinaDateKey, formatTravelDay, travelDayKey } from "@/lib/booking/admin-filters";
import { formatShortCode } from "@/lib/booking/codes";
import { normalizePassengerPhone } from "@/lib/booking/passenger-contact";
import { whatsappShareUrl } from "@/lib/booking/voucher";
import { prisma } from "@/lib/db/prisma";
import { surveyHistoryPath } from "./survey-link";

const dayMs = 86400000;
export const campaignId = "post-trip";
const contact = { select: { email: true, phone: true, firstName: true, lastName: true } } as const;
const common = { id: true, shortCode: true, status: true, passenger: contact, review: { select: { id: true } }, surveyOffer: true } as const;
const rideSelect = { ...common, code: true, roundTripId: true, route: { select: { from: true, to: true } },
  schedule: { select: { departureAt: true, arrivalAt: true } },
  airportDetails: { select: { direction: true, serviceDate: true, updatedAt: true, arrivalCompletedAt: true, surveyApprovedById: true, surveyCampaignVersion: true,
    surveyApprovedEmail: true, surveyApprovedPhone: true, flight: { select: { ...camposHorarioDeVuelo, status: true } } } },
  chapelcoDetails: { select: { serviceDate: true } } } as const;
const outingSelect = { ...common, excursionId: true, departureAt: true, excursion: { select: { name: true } } } as const;
type Ride = Prisma.ReservationGetPayload<{select: typeof rideSelect}>;
type Outing = Prisma.ExcursionBookingGetPayload<{select: typeof outingSelect}>;

export function rideEnd({ airportDetails: airport, chapelcoDetails: cerro, schedule }: Pick<Ride, "chapelcoDetails" | "schedule"> & {
  airportDetails: { direction: string; arrivalCompletedAt: Date | null; serviceDate: Date; flight: HorarioDeVuelo | null } | null
}) {
  if (airport?.direction === "ARRIVAL" && airport.arrivalCompletedAt) return +airport.arrivalCompletedAt;
  const at = airport?.flight ? horaEfectivaDelVuelo(airport.flight) : schedule?.departureAt;
  const day = travelDayKey(cerro?.serviceDate, at ?? airport?.serviceDate);
  return !cerro && !airport && schedule ? +schedule.arrivalAt : day ? dayAfter(day) : NaN;
}

function candidate(booking: Ride | Outing) {
  let end: number;
  let service: string;
  if ("excursion" in booking) {
    service = booking.excursion.name;
    end = dayAfter(argentinaDateKey(booking.departureAt));
  } else {
    const { airportDetails: airport, chapelcoDetails: cerro } = booking;
    end = rideEnd(booking);
    service = airport ? (airport.direction === "ARRIVAL" ? "Llegada desde el aeropuerto" : "Salida al aeropuerto") : cerro ? "Cerro Chapelco" : booking.route ? booking.route.from + " → " + booking.route.to : "Traslado";
  }
  const source = "excursion" in booking ? { excursionBookingId: booking.id } : { reservationId: booking.id };
  const detailPath = "excursion" in booking
    ? "/admin/excursiones/planilla?" + new URLSearchParams({ date: argentinaDateKey(booking.departureAt), excursion: booking.excursionId })
    : "/admin/reservas/" + encodeURIComponent(booking.code);
  const airport = "airportDetails" in booking ? booking.airportDetails : null;
  const arrival = airport?.direction === "ARRIVAL" ? airport : null;
  const flight = arrival?.flight;
  const expectedAt = flight ? horaEfectivaDelVuelo(flight) : arrival && new Date(arrival.serviceDate.toISOString().slice(0, 10) + "T00:00:00-03:00");
  return { source, detailPath, arrival, expectedAt, roundTripId: "roundTripId" in booking ? booking.roundTripId : null,
    pairedDeparture: "roundTripId" in booking && !!booking.roundTripId && airport?.direction === "DEPARTURE", id: booking.id, shortCode: booking.shortCode, service, end, status: booking.status,
    review: booking.review, offer: booking.surveyOffer, name: [booking.passenger.firstName, booking.passenger.lastName].join(" "),
    email: booking.passenger.email?.trim().toLowerCase(), phone: normalizePassengerPhone(booking.passenger.phone) };
}
function dayAfter(day: string) {
  return Date.parse(day + "T00:00:00-03:00") + dayMs;
}
export function expiry(now: Date, days: number) {
  return new Date(dayAfter(argentinaDateKey(new Date(+now + days * dayMs))) - 1);
}
type Candidate = ReturnType<typeof candidate>;

function flightWithdrawn(row: Candidate) {
  const flight = row.arrival?.flight;
  return flight?.status === "CANCELLED" || flight?.status === "DIVERTED" || flight?.source === "RETIRADO";
}

export function canConfirmArrival(row: Candidate, now: Date) {
  return row.status === "CONFIRMED" && !!row.arrival && !row.arrival.arrivalCompletedAt && !row.review && !row.offer &&
    !flightWithdrawn(row) &&
    !!row.expectedAt && +row.expectedAt <= +now && +row.expectedAt >= +now - 7 * dayMs;
}

export function approvalCurrent(row: Candidate, version: Date) {
  const a = row.arrival;
  return !!a?.surveyApprovedById && a.surveyCampaignVersion?.getTime() === +version &&
    !!row.phone && !!row.email && a.surveyApprovedPhone === row.phone && a.surveyApprovedEmail === row.email;
}

export function inviteAfter(row: Candidate, waitMinutes: number) {
  if (!row.arrival?.arrivalCompletedAt) return row.end;
  return arrivalInviteTime(row.arrival.arrivalCompletedAt, waitMinutes);
}

export function arrivalInviteTime(end: Date, waitMinutes: number) {
  const afterWait = +end + waitMinutes * 60_000;
  return afterWait < dayAfter(argentinaDateKey(end)) ? afterWait : +end;
}

export function eligible(row: ReturnType<typeof candidate>, now: Date) {
  if (flightWithdrawn(row)) return false;
  if (!row.offer && (row.pairedDeparture || (row.arrival && !row.arrival.arrivalCompletedAt))) return false;
  return row.status === "CONFIRMED" && !row.review && row.end <= +now;
}
export function recent(row: ReturnType<typeof candidate>, now: Date) {
  return eligible(row, now) && row.end >= +now - 7 * dayMs;
}
export async function lookupInvitation(shortCode: string, db: Prisma.TransactionClient = prisma) {
  const [ride, outing] = await Promise.all([
    db.reservation.findUnique({ where: { shortCode }, select: rideSelect }),
    db.excursionBooking.findUnique({ where: { shortCode }, select: outingSelect })
  ]);
  if (ride && outing) return null;
  const booking = ride ?? outing;
  return booking && candidate(booking);
}
export async function invitationByBooking(id: string, kind: FormDataEntryValue | null, db: Prisma.TransactionClient = prisma) {
  const booking = kind === "traslado" ? await db.reservation.findUnique({ where: { id }, select: rideSelect }) :
    kind === "excursion" ? await db.excursionBooking.findUnique({ where: { id }, select: outingSelect }) : null;
  return booking && candidate(booking);
}
export async function weeklyCandidates(now: Date, db: Prisma.TransactionClient = prisma) {
  // Cubre ambos lados de la medianoche. El corte final usa la llegada o el día argentino según el servicio.
  const range = { gte: new Date(+now - 9 * dayMs), lte: new Date(+now + dayMs) };
  const filter = { status: "CONFIRMED", review: null };
  const [rides, outings] = await Promise.all([
    db.reservation.findMany({ where: { ...filter, OR: [
      { schedule: { arrivalAt: range } }, { chapelcoDetails: { serviceDate: range } },
      { airportDetails: { arrivalCompletedAt: range } }, { airportDetails: { serviceDate: range } }, { airportDetails: { flight: { scheduledAt: range } } },
      { airportDetails: { flight: { estimatedAt: range } } }
    ] }, select: rideSelect }),
    db.excursionBooking.findMany({ where: { ...filter, departureAt: range }, select: outingSelect })
  ]);
  const rows = [...rides, ...outings].map(candidate).filter(row => recent(row, now) || canConfirmArrival(row, now));
  const filtered = await withoutInvitedPartner(rows, db);
  return filtered.sort((a, b) => b.end - a.end || a.id.localeCompare(b.id));
}

async function withoutInvitedPartner(rows: Candidate[], db: Prisma.TransactionClient) {
  const pairs = rows.flatMap(row => row.roundTripId && !row.offer ? [row.roundTripId] : []);
  const offered = pairs.length ? await db.reservation.findMany({
    where: { roundTripId: { in: pairs }, surveyOffer: { isNot: null } }, select: { roundTripId: true }
  }) : [];
  const alreadyInvited = new Set(offered.map(r => r.roundTripId));
  return rows.filter(row => row.offer || !row.roundTripId || !alreadyInvited.has(row.roundTripId));
}

export async function authorizedArrivals(now: Date, version: Date, waitMinutes: number, db: Prisma.TransactionClient) {
  const rides = await db.reservation.findMany({
    where: { status: "CONFIRMED", review: null, surveyOffer: null, airportDetails: {
      direction: "ARRIVAL", surveyCampaignVersion: version, surveyApprovedById: { not: null },
      arrivalCompletedAt: { gte: new Date(+now - 7 * dayMs), lte: now }
    } },
    select: rideSelect
  });
  return withoutInvitedPartner(rides.map(candidate).filter(row => !flightWithdrawn(row) && approvalCurrent(row, version) && inviteAfter(row, waitMinutes) <= +now), db);
}
export function invitationMessage(offer: SurveyOffer, origin: string, shortCode: string) {
  return whatsappShareUrl(offer.authorizedPhone, `Hola, somos La Araucana. ¿Cómo fue el viaje de tu reserva ${formatShortCode(shortCode)}? Si completás nuestra encuesta privada, recibís un ${offer.percent}% de descuento en una excursión, cualquiera sea tu opinión. Podés usarlo desde Mis viajes en las salidas habilitadas o en la oficina hasta el ${formatTravelDay(argentinaDateKey(offer.expiresAt))}. Entrá con el correo de tu reserva: ${origin}${surveyHistoryPath(offer.id)}`);
}
