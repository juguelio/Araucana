import type { Prisma, SurveyOffer } from "@prisma/client";
import { camposHorarioDeVuelo, horaEfectivaDelVuelo } from "@/lib/airport/effective-time";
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
const rideSelect = { ...common, code: true, route: { select: { from: true, to: true } },
  schedule: { select: { departureAt: true, arrivalAt: true } },
  airportDetails: { select: { serviceDate: true, flight: { select: camposHorarioDeVuelo } } },
  chapelcoDetails: { select: { serviceDate: true } } } as const;
const outingSelect = { ...common, excursionId: true, departureAt: true, excursion: { select: { name: true } } } as const;
type Ride = Prisma.ReservationGetPayload<{select: typeof rideSelect}>;
type Outing = Prisma.ExcursionBookingGetPayload<{select: typeof outingSelect}>;

export function rideEnd({ airportDetails: airport, chapelcoDetails: cerro, schedule }: Pick<Ride, "airportDetails" | "chapelcoDetails" | "schedule">) {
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
    service = airport ? "Aeropuerto" : cerro ? "Cerro Chapelco" : booking.route ? booking.route.from + " → " + booking.route.to : "Traslado";
  }
  const source = "excursion" in booking ? { excursionBookingId: booking.id } : { reservationId: booking.id };
  const detailPath = "excursion" in booking
    ? "/admin/excursiones/planilla?" + new URLSearchParams({ date: argentinaDateKey(booking.departureAt), excursion: booking.excursionId })
    : "/admin/reservas/" + encodeURIComponent(booking.code);
  return { source, detailPath, id: booking.id, shortCode: booking.shortCode, service, end, status: booking.status,
    review: booking.review, offer: booking.surveyOffer, name: [booking.passenger.firstName, booking.passenger.lastName].join(" "),
    email: booking.passenger.email?.trim().toLowerCase(), phone: normalizePassengerPhone(booking.passenger.phone) };
}
function dayAfter(day: string) {
  return Date.parse(day + "T00:00:00-03:00") + dayMs;
}
export function expiry(now: Date, days: number) {
  return new Date(dayAfter(argentinaDateKey(new Date(+now + days * dayMs))) - 1);
}
export function eligible(row: ReturnType<typeof candidate>, now: Date) {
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
export async function weeklyCandidates(now: Date) {
  // Cubre ambos lados de la medianoche. El corte final usa la llegada o el día argentino según el servicio.
  const range = { gte: new Date(+now - 9 * dayMs), lte: new Date(+now + dayMs) };
  const filter = { status: "CONFIRMED", review: null };
  const [rides, outings] = await Promise.all([
    prisma.reservation.findMany({ where: { ...filter, OR: [
      { schedule: { arrivalAt: range } }, { chapelcoDetails: { serviceDate: range } },
      { airportDetails: { serviceDate: range } }, { airportDetails: { flight: { scheduledAt: range } } },
      { airportDetails: { flight: { estimatedAt: range } } }
    ] }, select: rideSelect }),
    prisma.excursionBooking.findMany({ where: { ...filter, departureAt: range }, select: outingSelect })
  ]);
  return [...rides, ...outings].map(candidate).filter(row => recent(row, now)).sort((a,b) => b.end - a.end || a.id.localeCompare(b.id));
}
export function invitationMessage(offer: SurveyOffer, origin: string, shortCode: string) {
  return whatsappShareUrl(offer.authorizedPhone, `Hola, somos La Araucana. ¿Cómo fue el viaje de tu reserva ${formatShortCode(shortCode)}? Si completás nuestra encuesta privada, recibís un ${offer.percent}% de descuento en una excursión, cualquiera sea tu opinión. Podés canjearlo en la oficina hasta el ${formatTravelDay(argentinaDateKey(offer.expiresAt))}. Entrá con el correo de tu reserva: ${origin}${surveyHistoryPath(offer.id)}`);
}
