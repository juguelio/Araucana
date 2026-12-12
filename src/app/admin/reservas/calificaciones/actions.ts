"use server";

import { redirect } from "next/navigation";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { camposHorarioDeVuelo, horaEfectivaDelVuelo } from "@/lib/airport/effective-time";
import { normalizeShortCode } from "@/lib/booking/codes";
import { argentinaDateKey, travelDayKey } from "@/lib/booking/admin-filters";
import { normalizePassengerPhone } from "@/lib/booking/passenger-contact";
import { prisma } from "@/lib/db/prisma";

const base = "/admin/reservas/calificaciones";
function fail(reason: string): never { redirect(base + "?error=" + encodeURIComponent(reason)); }

export async function prepararInvitacion(form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const shortCode = normalizeShortCode(String(form.get("reserva") ?? ""));
  const percent = Number(form.get("percent"));
  const date = String(form.get("vence") ?? "");
  const expiresAt = new Date(date + "T23:59:59.999-03:00");
  if (!/^[A-Z0-9]{8}$/.test(shortCode) || !Number.isInteger(percent) || percent < 1 || percent > 99 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+expiresAt) ||
      argentinaDateKey(expiresAt) !== date || +expiresAt <= Date.now() || form.get("consentimiento") !== "on")
    fail("Revisá el código, el descuento, el vencimiento y la autorización para WhatsApp.");

  const contact = { select: { email: true, phone: true } } as const;
  const [ride, outing] = await Promise.all([
    prisma.reservation.findUnique({ where: { shortCode }, select: { id: true, status: true, passenger: contact,
      review: { select: { id: true } }, schedule: { select: { arrivalAt: true, departureAt: true } },
      airportDetails: { select: { serviceDate: true, flight: { select: camposHorarioDeVuelo } } }, chapelcoDetails: { select: { serviceDate: true } } } }),
    prisma.excursionBooking.findUnique({ where: { shortCode }, select: { id: true, status: true, passenger: contact,
      review: { select: { id: true } }, departureAt: true } })
  ]);
  const booking = ride ?? outing;
  if (!booking || (ride && outing)) fail("No se pudo identificar una reserva única con ese código.");
  const flight = ride?.airportDetails?.flight;
  const at = flight ? horaEfectivaDelVuelo(flight) : ride?.schedule?.departureAt;
  const day = outing ? argentinaDateKey(outing.departureAt)
    : travelDayKey(ride?.chapelcoDetails?.serviceDate, at ?? ride?.airportDetails?.serviceDate);
  const past = ride?.schedule && !ride.airportDetails && !ride.chapelcoDetails
    ? +ride.schedule.arrivalAt <= Date.now() : day && day < argentinaDateKey();
  if (booking.status !== "CONFIRMED" || !past || booking.review)
    fail("Elegí una reserva confirmada ya finalizada con la encuesta pendiente.");
  const phone = normalizePassengerPhone(booking.passenger.phone);
  const email = booking.passenger.email?.trim().toLowerCase();
  if (!email || !phone) fail("Completá el email y el teléfono del titular en la reserva.");
  const source = ride ? { reservationId: ride.id } : { excursionBookingId: booking.id };
  const offer = await prisma.surveyOffer.upsert({ where: source, update: {},
    create: { ...source, percent, expiresAt, authorizedPhone: phone, recipientEmail: email, createdById: actor.id } });
  if (offer.recipientEmail !== email || offer.authorizedPhone !== phone || +offer.expiresAt <= Date.now())
    fail("Ya existe una invitación vencida o con otros datos de contacto para esta reserva.");
  redirect(base + "?invitacion=" + offer.id);
}
