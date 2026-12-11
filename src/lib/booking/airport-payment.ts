import { randomUUID } from "node:crypto";
import { ApiError } from "@/lib/api/responses";
import { recordAudit, type AuditActor } from "@/lib/audit/record";
import { normalizeReceipt } from "@/lib/payments/receipt-normalization";
import { del } from "@vercel/blob";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { storeManualPaymentReceipt } from "@/lib/payments/receipt-storage";
import { canRegisterManualPayment } from "./admin-price";
import { isShortCode, normalizeShortCode } from "./codes";
import { BookingError } from "./repository";

export const airportPaymentDetailsSchema = z.object({ reference: z.string().trim().max(120) });

export type AirportPaymentQuote = { code: string; totalCents: number; currency: string };

export async function findAirportPaymentReservations(code: string, otherCodes: string[] = [], db: Prisma.TransactionClient = prisma) {
  const requested = [
    { field: "code" as const, value: code },
    ...otherCodes.map((value) => !value.toUpperCase().startsWith("ARC-") && isShortCode(value)
      ? { field: "shortCode" as const, value: normalizeShortCode(value) }
      : { field: "code" as const, value: value.toUpperCase() })
  ];
  const select = {
    id: true, code: true, shortCode: true, status: true, bookingMode: true, totalCents: true, currency: true,
    passenger: { select: { firstName: true, lastName: true } },
    airportDetails: { select: { flightNumber: true } },
    payment: { select: { status: true, provider: true, receiptBlobPathname: true, receiptFileName: true } }
  } satisfies Prisma.ReservationSelect;
  const matches = await db.reservation.findMany({ where: { OR: requested.map(({ field, value }) => ({ [field]: value })) }, select });
  const byCode = new Map(matches.map((reservation) => [reservation.code, reservation]));
  const byShortCode = new Map(matches.map((reservation) => [reservation.shortCode, reservation]));
  const added = new Set<string>();
  const reservations = requested.map(({ field, value }) => {
    const reservation = (field === "shortCode" ? byShortCode : byCode).get(value);
    if (!reservation) throw new BookingError("RESERVATION_NOT_FOUND", "No encontramos una de las reservas. Revisá el código.");
    if (added.has(reservation.id)) throw new BookingError("PAYMENT_LOCKED", "Esa reserva ya está incluida en el pago.");
    if (reservation.bookingMode !== "AIRPORT" || !canRegisterManualPayment(reservation.status, reservation.totalCents, reservation.payment)) {
      throw new BookingError("PAYMENT_LOCKED", "Elegí reservas de aeropuerto que todavía admitan un pago.");
    }
    added.add(reservation.id);
    return reservation;
  });

  if (reservations.some((reservation) => reservation.currency !== reservations[0].currency)) {
    throw new BookingError("PAYMENT_LOCKED", "Todas las reservas del pago deben tener la misma moneda.");
  }
  return reservations;
}

export async function registerAirportPayment(quote: AirportPaymentQuote[], details: z.infer<typeof airportPaymentDetailsSchema>, receipt?: File, actor?: AuditActor) {
  const [primary, ...others] = quote;
  if (!primary || others.length === 0) {
    throw new BookingError("PAYMENT_LOCKED", "Agregá otra reserva para registrar una transferencia compartida.");
  }
  const otherCodes = others.map(({ code }) => code);

  function verifyQuote(reservations: Awaited<ReturnType<typeof findAirportPaymentReservations>>) {
    if (reservations.length !== quote.length || reservations.some((reservation, index) => {
      const expected = quote[index];
      return reservation.code !== expected.code || reservation.currency !== expected.currency || reservation.totalCents !== expected.totalCents;
    })) {
      throw new BookingError("PAYMENT_LOCKED", "Cambió el importe de una reserva. Volvé a abrir Registrar pago y revisá el total.");
    }
    if (receipt && reservations.some((reservation) => reservation.payment?.receiptBlobPathname)) {
      throw new BookingError("PAYMENT_LOCKED", "Ya hay un comprobante cargado. Revisalo antes de registrar el pago.");
    }
  }

  let stored: Awaited<ReturnType<typeof storeManualPaymentReceipt>> | undefined;
  if (receipt) {
    if (receipt.size > 4 * 1024 * 1024) throw new BookingError("INVALID_RECEIPT", "El comprobante no puede superar 4 MB.");
    const normalized = await normalizeReceipt(receipt, { maxSizeBytes: 4 * 1024 * 1024 }).catch((error) => {
      if (error instanceof ApiError) throw new BookingError("INVALID_RECEIPT", error.message);
      throw error;
    });
    verifyQuote(await findAirportPaymentReservations(primary.code, otherCodes));
    if (!process.env.BLOB_READ_WRITE_TOKEN) throw new BookingError("INVALID_RECEIPT", "La carga de comprobantes no está disponible en este momento.");
    stored = await storeManualPaymentReceipt(primary.code, normalized).catch(() => {
      throw new BookingError("INVALID_RECEIPT", "No pudimos subir el comprobante. Intentalo nuevamente.");
    });
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const reservations = await findAirportPaymentReservations(primary.code, otherCodes, tx);
      verifyQuote(reservations);
      const transferGroupId = randomUUID();
      const approvedAt = new Date();

      for (const reservation of reservations) {
        const proof = reservation.code === primary.code ? stored : undefined;
        const paymentData = {
          status: "APPROVED", approvedAt, amountCents: reservation.totalCents, currency: reservation.currency, appliedCents: null,
          method: "Transferencia", externalRef: details.reference || null, transferGroupId,
          ...(proof && {
            receiptBlobUrl: proof.blobUrl, receiptBlobPathname: proof.blobPathname, receiptFileName: proof.fileName,
            receiptContentType: proof.contentType, receiptSize: proof.size, receiptUploadedAt: proof.uploadedAt
          })
        };
        await tx.payment.upsert({
          where: { reservationId: reservation.id }, update: paymentData,
          create: { ...paymentData, reservationId: reservation.id, provider: "MANUAL" }
        });
        await recordAudit(tx, {
          actor,
          action: "PAYMENT_REGISTERED",
          entity: "RESERVATION",
          entityId: reservation.id,
          entityLabel: reservation.code,
          summary: `Transferencia registrada junto a otras reservas (${reservations.length} en total).`
        });
      }
      await tx.reservation.updateMany({
        where: { id: { in: reservations.map(({ id }) => id) }, status: "PENDING_PAYMENT" },
        data: { status: "CONFIRMED" }
      });
      return reservations.map((reservation) => reservation.code);
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (stored) await del(stored.blobPathname).catch(() => console.warn("No se pudo limpiar un comprobante sin asociar."));
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
      throw new BookingError("BOOKING_BUSY", "Otro operador modificó una de las reservas. Revisá el estado e intentalo de nuevo.");
    }
    throw error;
  }
}
