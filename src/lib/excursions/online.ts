import type { Prisma, TravelerAccount } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { createReservationShortCode } from "@/lib/booking/codes";
import { excursionDiscount, occupiedSeats, saveExcursionBooking } from "./booking-repository";
import { lockExcursionInventory } from "./repository";
import { ExcursionError } from "./validation";

const available = { isPublished: true, priceCents: { gt: 0 }, onlineCapacity: { not: null }, photos: { some: {} } } satisfies Prisma.ExcursionWhereInput;
export const MAX_ONLINE_PARTY = 20;

export async function listOnlineExcursions(id?: string) {
  const now = new Date();
  const excursions = await prisma.excursion.findMany({
    where: { ...available, id, departures: { some: { departureAt: { gt: now } } } },
    select: {
      id: true, name: true, duration: true, priceCents: true, currency: true, onlineCapacity: true,
      departures: { where: { departureAt: { gt: now } }, select: { id: true, departureAt: true }, orderBy: { departureAt: "asc" } }
    },
    orderBy: { name: "asc" }
  });
  const sold = excursions.length ? await prisma.excursionBooking.groupBy({
    by: ["excursionId", "departureAt"],
    where: { excursionId: { in: excursions.map(e => e.id) }, departureAt: { gt: now }, status: { not: "CANCELLED" } },
    _sum: { passengerCount: true }
  }) : [];
  const counts = new Map(sold.map(row => [row.excursionId + ":" + +row.departureAt, row._sum.passengerCount ?? 0]));
  return excursions.map(excursion => ({
    ...excursion,
    departures: excursion.departures.map(departure => ({
      ...departure, remaining: Math.max(0, (excursion.onlineCapacity ?? 0) - (counts.get(excursion.id + ":" + +departure.departureAt) ?? 0))
    }))
  }));
}

export async function findOnlineCoupon(id: string, traveler: TravelerAccount, tx: Prisma.TransactionClient = prisma) {
  return tx.surveyOffer.findFirst({
    where: {
      id, recipientEmail: traveler.email, coupon: { not: null }, expiresAt: { gt: new Date() }, redeemedBookingId: null,
      ...(!traveler.hostedEmail && { OR: [
        { reservation: { travelerClaims: { some: { googleSub: traveler.googleSub } } } },
        { excursionBooking: { onlineTravelerId: traveler.googleSub } }
      ] })
    },
    select: { id: true, coupon: true, percent: true, expiresAt: true }
  });
}

type BookingInput = {
  code: string;
  excursionId: string;
  departureId: string;
  count: number;
  expectedUnitCents: number;
  expectedCurrency: string;
  expectedPercent: number;
  offerId: string;
  firstName: string;
  lastName: string;
  documentType: string;
  documentId: string;
  phone: string;
};

export async function bookOnlineExcursion(traveler: TravelerAccount, input: BookingInput) {
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > MAX_ONLINE_PARTY)
    throw new ExcursionError("Revisá la cantidad de pasajeros.");
  return prisma.$transaction(async tx => {
    await lockExcursionInventory(tx, input.excursionId);
    const prior = await tx.excursionBooking.findFirst({
      where: { code: input.code, excursionId: input.excursionId, onlineTravelerId: traveler.googleSub },
      select: { id: true, status: true }
    });
    if (prior?.status === "CANCELLED") throw new ExcursionError("Esa reserva fue cancelada. Volvé a elegir una salida.");
    if (prior) return prior;
    const excursion = await tx.excursion.findFirst({
      where: { id: input.excursionId, ...available },
      select: { id: true, priceCents: true, currency: true, onlineCapacity: true }
    });
    const departure = excursion && await tx.excursionDeparture.findFirst({
      where: { id: input.departureId, excursionId: excursion.id, departureAt: { gt: new Date() } }
    });
    if (!excursion || !departure || !excursion.onlineCapacity || !excursion.priceCents)
      throw new ExcursionError("Esa salida ya no está disponible. Volvé a elegir una fecha.");
    const where = { excursionId: excursion.id, departureAt: departure.departureAt };
    const existing = await tx.excursionBooking.findFirst({
      where: { ...where, onlineTravelerId: traveler.googleSub, status: { not: "CANCELLED" } }, select: { id: true }
    });
    if (existing) throw new ExcursionError("Ya tenés una reserva para esa salida. Podés verla en Mis viajes.");
    if (await occupiedSeats(tx, excursion.id, departure.departureAt) + input.count > excursion.onlineCapacity)
      throw new ExcursionError("Ya no quedan suficientes lugares. Elegí otra salida o menos pasajeros.");
    const offer = input.offerId ? await findOnlineCoupon(input.offerId, traveler, tx) : null;
    if (input.offerId && !offer?.coupon) throw new ExcursionError("El cupón venció o ya fue utilizado. Volvé a Mis viajes para revisar el descuento.");
    if (excursion.priceCents !== input.expectedUnitCents || excursion.currency !== input.expectedCurrency ||
        (offer?.percent ?? 0) !== input.expectedPercent)
      throw new ExcursionError("El precio cambió. Volvé a abrir la salida para confirmar el importe actualizado.");
    const totalCents = excursion.priceCents * input.count;
    if (totalCents > 2147483647 || totalCents - excursionDiscount(totalCents, offer?.percent ?? 0) <= 0)
      throw new ExcursionError("El total está fuera del rango permitido. Consultá a la oficina.");
    return saveExcursionBooking(tx, {
      code: input.code, shortCode: createReservationShortCode(), excursionId: excursion.id, departureAt: departure.departureAt,
      passengerCount: input.count, totalCents, surveyCoupon: offer?.coupon ?? undefined,
      passenger: { firstName: input.firstName, lastName: input.lastName, email: traveler.email,
        phone: input.phone, documentType: input.documentType, documentId: input.documentId }
    }, excursion.currency, traveler.googleSub);
  });
}

/** Al cancelar una reserva sin pagar, queda libre el lugar y se desvincula el canje. */
export async function cancelPendingOnlineExcursion(id: string, travelerId?: string) {
  return prisma.$transaction(async tx => {
    const booking = await tx.excursionBooking.findFirst({
      where: { id, onlineTravelerId: travelerId ?? { not: null } }, select: { excursionId: true }
    });
    if (!booking) return false;
    await lockExcursionInventory(tx, booking.excursionId);
    const cancelled = await tx.excursionBooking.updateMany({
      where: { id, onlineTravelerId: travelerId ?? { not: null }, status: "PENDING_PAYMENT", departureAt: { gt: new Date() } },
      data: { status: "CANCELLED" }
    });
    if (!cancelled.count) return false;
    await tx.surveyOffer.updateMany({ where: { redeemedBookingId: id }, data: { redeemedBookingId: null, discountCents: null } });
    return true;
  });
}
