import { z } from "zod";
import { collectionCurrency } from "@/lib/payments/currency";
import { parseMoney } from "@/lib/special-trips/data";

export const reservationPriceError = "Ingresá un precio válido, sin separadores de miles y con hasta dos decimales.";

export const reservationPriceCents = z.number().int().min(0).max(2_147_483_647);

export const reservationPriceOverrideFields = {
  overrideTotalCents: reservationPriceCents.optional(),
  overrideCurrency: collectionCurrency.optional()
};

export const reservationAmountOutOfRange = "El importe total supera el máximo que admite una reserva (21.474.836,47).";

export function parseReservationPrice(value: string) {
  return parseMoney(value.trim());
}

export function reservationPriceOverride(value: string, referredBy: string) {
  if (value.trim() === "") return referredBy ? 0 : undefined;
  return parseReservationPrice(value);
}

export function canCorrectManualPayment(status: string, payment?: { provider: string; status: string } | null) {
  return (status === "PENDING_PAYMENT" || status === "CONFIRMED") &&
    payment?.provider === "MANUAL" && payment.status === "APPROVED";
}

/**
 * Cuándo se puede escribir el precio de una reserva.
 *
 * Antes sólo se podía con la reserva **pendiente de pago**, y eso dejaba sin salida a las reservas
 * derivadas por una agencia o un colegio: nacen con importe 0 y estado confirmado, así que no había
 * forma de ponerles el precio ni, sin precio, de registrar el pago (audio del 6-dic: «cuando voy a
 * editar la reserva no tengo un lugar donde editar»).
 *
 * La regla ahora es la que importa para la plata: el precio se escribe mientras **no haya plata
 * registrada**. Si ya hay un pago aprobado, o un comprobante esperando revisión, no se toca el
 * precio: se corrige el pago.
 */
export function canEditReservationTotal(status: string, payment?: {
  provider: string;
  status: string;
  receiptBlobPathname?: string | null;
} | null) {
  if (status !== "PENDING_PAYMENT" && status !== "CONFIRMED") return false;
  if (!payment) return true;
  return payment.provider === "MANUAL" && (
    payment.status === "REJECTED" || (payment.status === "PENDING" && !payment.receiptBlobPathname)
  );
}

export function canRegisterManualPayment(status: string, totalCents: number, payment?: { provider: string; status: string } | null) {
  return (status === "PENDING_PAYMENT" || status === "CONFIRMED") && totalCents > 0 &&
    (!payment || (payment.provider === "MANUAL" && (payment.status === "PENDING" || payment.status === "REJECTED")));
}
