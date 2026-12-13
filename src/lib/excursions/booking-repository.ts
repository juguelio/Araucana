import type { Prisma } from "@prisma/client";
import { readBookingLocations, type BookingLocations } from "@/lib/booking/map-locations";
import { prisma } from "@/lib/db/prisma";
import { rangoDelDia } from "@/lib/airport/booking";
import type { ExcursionSheetBookingInput } from "./sheet";
import { lockExcursionInventory } from "./repository";
import { ExcursionError } from "./validation";

/**
 * Ventas de excursión de un día, con lo que necesita la planilla (#110).
 *
 * El día se busca por `departureAt` (la salida que se vendió), no por `createdAt`: la planilla es de
 * lo que sale ese día. Las canceladas quedan afuera; las que tienen el pago pendiente entran, porque el
 * guía cobra contra esa hoja — igual que la orden de servicio del chofer.
 */
export async function getExcursionBookingsForDay(
  date: string,
  excursionId?: string | null
): Promise<ExcursionSheetBookingInput[]> {
  const { desde, hasta } = rangoDelDia(date);

  const bookings = await prisma.excursionBooking.findMany({
    where: {
      status: { not: "CANCELLED" },
      departureAt: { gte: desde, lt: hasta },
      ...(excursionId ? { excursionId } : {})
    },
    orderBy: [{ departureAt: "asc" }, { createdAt: "asc" }],
    include: {
      excursion: { select: { id: true, name: true, duration: true } },
      passenger: true
    }
  });

  return bookings.map((booking) => ({
    code: booking.code,
    shortCode: booking.shortCode,
    excursionId: booking.excursionId,
    excursionName: booking.excursion.name,
    duration: booking.excursion.duration,
    departureAt: booking.departureAt,
    passengerCount: booking.passengerCount,
    totalCents: booking.totalCents,
    currency: booking.currency,
    status: booking.status,
    onlineId: booking.onlineTravelerId ? booking.id : undefined,
    paidAmountCents: booking.paidAmountCents,
    paidCurrency: booking.paidCurrency,
    referredBy: booking.referredBy,
    locations: readBookingLocations(booking.locations),
    passenger: {
      firstName: booking.passenger.firstName,
      lastName: booking.passenger.lastName,
      documentType: booking.passenger.documentType,
      documentId: booking.passenger.documentId,
      phone: booking.passenger.phone,
      email: booking.passenger.email
    }
  }));
}

export type NuevaVentaDeExcursion = {
  excursionId: string;
  departureAt: Date;
  passengerCount: number;
  totalCents: number;
  currency?: string;
  referredBy?: string | null;
  notes?: string | null;
  locations?: BookingLocations;
  passenger: {
    firstName: string;
    lastName: string;
    email?: string;
    phone: string;
    documentType: string;
    documentId: string;
    nationality?: string | null;
  };
  code: string;
  shortCode: string;
  surveyCoupon?: string;
};

export class InvalidSurveyCoupon extends Error {}

export function excursionDiscount(subtotalCents: number, percent: number) {
  return Math.round(subtotalCents * percent / 100);
}

/** La consulta de precio y la venta usan las mismas condiciones y el mismo redondeo en centavos. */
export async function quoteExcursionCoupon(code: string, email: string | undefined, subtotalCents: number, db: Prisma.TransactionClient = prisma) {
  const offer = await db.surveyOffer.findUnique({
    where: { coupon: code.trim().toUpperCase() },
    select: { id: true, recipientEmail: true, redeemedBookingId: true, expiresAt: true, percent: true }
  });
  if (!offer || offer.recipientEmail !== email?.trim().toLowerCase() || offer.redeemedBookingId || +offer.expiresAt <= Date.now())
    throw new InvalidSurveyCoupon("Revisá el cupón y el email del titular. El cupón debe estar vigente y disponible.");
  const discountCents = excursionDiscount(subtotalCents, offer.percent);
  if (!Number.isSafeInteger(subtotalCents) || subtotalCents <= 0 || !discountCents)
    throw new InvalidSurveyCoupon("El importe debe permitir aplicar el descuento.");
  return { offerId: offer.id, percent: offer.percent, subtotalCents, discountCents, totalCents: subtotalCents - discountCents };
}

/** La oficina y Mis viajes toman el mismo bloqueo antes de contabilizar el cupo de la salida. */
export async function occupiedSeats(tx: Prisma.TransactionClient, excursionId: string, departureAt: Date) {
  const occupied = await tx.excursionBooking.aggregate({
    where: { excursionId, departureAt, status: { not: "CANCELLED" } }, _sum: { passengerCount: true }
  });
  return occupied._sum.passengerCount ?? 0;
}

export async function saveExcursionBooking(tx: Prisma.TransactionClient, input: NuevaVentaDeExcursion, currency: string, onlineTravelerId?: string) {
  const quote = input.surveyCoupon ? await quoteExcursionCoupon(input.surveyCoupon, input.passenger.email, input.totalCents, tx) : null;
  const booking = await tx.excursionBooking.create({
    data: {
      code: input.code,
      shortCode: input.shortCode,
      excursion: { connect: { id: input.excursionId } },
      departureAt: input.departureAt,
      passenger: { create: {
        firstName: input.passenger.firstName.trim(),
        lastName: input.passenger.lastName.trim(),
        email: input.passenger.email?.trim() ?? "",
        phone: input.passenger.phone.trim(),
        documentType: input.passenger.documentType.trim(),
        documentId: input.passenger.documentId.trim(),
        nationality: input.passenger.nationality?.trim() || null
      } },
      passengerCount: input.passengerCount,
      totalCents: quote?.totalCents ?? input.totalCents,
      currency,
      ...(onlineTravelerId && { onlineTraveler: { connect: { googleSub: onlineTravelerId } } }),
      referredBy: input.referredBy?.trim() || null,
      ...(input.locations && Object.keys(input.locations).length > 0 && { locations: input.locations }),
      notes: input.notes?.trim() || null
    }
  });
  if (quote) {
    const used = await tx.surveyOffer.updateMany({
      where: { id: quote.offerId, redeemedBookingId: null, expiresAt: { gt: new Date() } },
      data: { redeemedBookingId: booking.id, discountCents: quote.discountCents }
    });
    if (!used.count) throw new InvalidSurveyCoupon("El cupón ya fue usado o venció.");
  }
  return booking;
}

/** Alta de oficina, que comparte la capacidad con Mis viajes cuando la excursión la tiene configurada. */
export async function createExcursionBooking(input: NuevaVentaDeExcursion) {
  return prisma.$transaction(async tx => {
    await lockExcursionInventory(tx, input.excursionId);
    const excursion = await tx.excursion.findUniqueOrThrow({ where: { id: input.excursionId }, select: { currency: true, onlineCapacity: true } });
    if (excursion.onlineCapacity !== null) {
      // Con venta online abierta la salida tiene que ser una de las publicadas: el cupo se cuenta
      // por fecha y hora exactas, y una hora tipeada distinta dejaría lugares sin descontar.
      const published = await tx.excursionDeparture.findUnique({
        where: { excursionId_departureAt: { excursionId: input.excursionId, departureAt: input.departureAt } },
        select: { id: true }
      });
      if (!published) throw new ExcursionError(await publishedDeparturesHint(tx, input.excursionId));
      if (await occupiedSeats(tx, input.excursionId, input.departureAt) + input.passengerCount > excursion.onlineCapacity)
        throw new ExcursionError("No quedan suficientes lugares en esa salida.");
    }
    return saveExcursionBooking(tx, input, input.currency ?? excursion.currency);
  });
}

/** Mensaje con las próximas salidas anunciadas, para corregir fecha y hora sin adivinar. */
async function publishedDeparturesHint(tx: Prisma.TransactionClient, excursionId: string) {
  const next = await tx.excursionDeparture.findMany({
    where: { excursionId, departureAt: { gt: new Date() } }, orderBy: { departureAt: "asc" }, take: 3, select: { departureAt: true }
  });
  const when = next.map(d => new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Salta" }).format(d.departureAt));
  return when.length
    ? `Esa salida no está publicada. La excursión vende online: elegí una de estas fechas: ${when.join(" · ")}.`
    : "Esa salida no está publicada. Cargá primero las fechas en la excursión o quitá el cupo online.";
}
