"use server";

import { DISABILITY_DOCUMENT_PROVIDER } from "@/lib/booking/disability-fare";
import { revalidatePath } from "next/cache";
import { uploadReservationReceipt } from "@/lib/payments/receipt-upload";
import { ApiError } from "@/lib/api/responses";
import { AuthorizationError } from "@/lib/auth/service";
import { BookingError } from "@/lib/booking/repository";
import { validateReceiptFile } from "@/lib/payments/receipt-storage";
import { receiptMissingFileMessage } from "@/lib/payments/receipt-validation";

export type UploadReceiptState = {
  ok: boolean;
  message: string;
};

export async function uploadManualPaymentReceiptAction(
  _previousState: UploadReceiptState,
  formData: FormData
): Promise<UploadReceiptState> {
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const receipt = formData.get("receipt");

  if (!code) {
    return {
      ok: false,
      message: "No encontramos el codigo de reserva."
    };
  }

  if (!(receipt instanceof File)) {
    return {
      ok: false,
      message: receiptMissingFileMessage
    };
  }

  const validationError = validateReceiptFile(receipt);
  if (validationError) {
    return {
      ok: false,
      message: validationError
    };
  }

  try {
    const reservation = await uploadReservationReceipt(code, receipt);
    revalidatePath("/admin/reservas");
    revalidatePath(`/reservas/${code}`);

    return {
      ok: true,
      message: reservation.payment?.provider === DISABILITY_DOCUMENT_PROVIDER
        ? "Comprobante recibido. Administración va a revisar tu solicitud."
        : "Comprobante recibido. El equipo de Araucana va a validar el pago."
    };
  } catch (error) {
    if (error instanceof ApiError || error instanceof AuthorizationError || (error instanceof BookingError && (error.code === "PAYMENT_LOCKED" || error.code === "BOOKING_BUSY"))) {
      return { ok: false, message: error.message };
    }
    if (error instanceof BookingError && error.code === "RESERVATION_NOT_FOUND") {
      return {
        ok: false,
        message: "No encontramos esa reserva."
      };
    }

    return {
      ok: false,
      message: "No pudimos subir el comprobante. Intentalo nuevamente."
    };
  }
}

export type PagoOnlineState = { url?: string; error?: string };

/**
 * «Pagar con Payway»: arma el cobro (o reusa el link vigente) y devuelve a dónde mandar al pasajero.
 * El link privado de la reserva es la llave, igual que para subir el comprobante.
 */
export async function iniciarPagoOnlineAction(code: string): Promise<PagoOnlineState> {
  const { requireReservationAccess } = await import("@/lib/booking/access");
  const { iniciarPagoOnline, PagoOnlineError } = await import("@/lib/payments/online-checkout");
  const { siteOrigin } = await import("@/lib/site-origin");
  const normalized = code.trim().toUpperCase();
  try {
    await requireReservationAccess(normalized);
    const { url } = await iniciarPagoOnline(normalized, await siteOrigin());
    return { url };
  } catch (error) {
    if (error instanceof AuthorizationError) return { error: "No tenés acceso a esta reserva." };
    if (error instanceof PagoOnlineError) return { error: error.message };
    console.error(JSON.stringify({ evento: "pago_online_inicio_fallido", error: error instanceof Error ? error.message : "desconocido" }));
    return { error: "No pudimos abrir el pago. Probá de nuevo en unos minutos." };
  }
}
