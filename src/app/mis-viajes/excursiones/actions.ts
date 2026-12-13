"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPrivateReservationCode } from "@/lib/booking/codes";
import { normalizePassengerDocument, normalizePassengerPhone, passengerDocumentError } from "@/lib/booking/passenger-contact";
import { InvalidSurveyCoupon } from "@/lib/excursions/booking-repository";
import { bookOnlineExcursion, cancelPendingOnlineExcursion, MAX_ONLINE_PARTY } from "@/lib/excursions/online";
import { ExcursionError } from "@/lib/excursions/validation";
import { currentTraveler } from "@/lib/traveler/session";

const inputSchema = z.object({
  departureId: z.string().min(1),
  count: z.coerce.number().int().min(1).max(MAX_ONLINE_PARTY),
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(7).max(35),
  documentType: z.enum(["DNI", "Pasaporte", "Cedula"]),
  documentId: z.string().trim().min(1).max(30)
});

const refresh = () => {
  revalidatePath("/mis-viajes");
  revalidatePath("/mis-viajes/excursiones");
  revalidatePath("/admin/excursiones/planilla");
  revalidatePath("/admin/reservas/calificaciones");
};

type BookingQuote = { code: string; excursionId: string; expectedUnitCents: number; expectedCurrency: string; expectedPercent: number; offerId: string };

export async function reservarExcursion(quote: BookingQuote, _state: { error: string }, form: FormData) {
  const traveler = await currentTraveler();
  if (!traveler) redirect("/mis-viajes");
  const parsed = inputSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success || !isPrivateReservationCode(quote.code))
    return { error: "Revisá la salida, la cantidad de personas y los datos del titular." };
  const { phone, documentType, documentId } = parsed.data;
  const normalizedPhone = normalizePassengerPhone(phone);
  if (!normalizedPhone) return { error: "Ingresá un teléfono válido con código de área." };
  const invalidDocument = passengerDocumentError(documentType, documentId);
  if (invalidDocument) return { error: invalidDocument };
  const booking = await bookOnlineExcursion(traveler, {
    ...quote, ...parsed.data, phone: normalizedPhone, documentId: normalizePassengerDocument(documentType, documentId)
  }).catch((error: unknown) => {
    if (error instanceof ExcursionError || error instanceof InvalidSurveyCoupon) return { error: error.message };
    console.error("[excursiones] Alta desde Mis viajes falló", { name: error instanceof Error ? error.name : "UnknownError" });
    return { error: "No pudimos guardar la reserva. Intentá de nuevo." };
  });
  if ("error" in booking) return booking;
  refresh();
  redirect("/mis-viajes?reservaExcursion=" + encodeURIComponent(booking.id));
}

export async function cancelarMiExcursion(id: string, _form: FormData) {
  const traveler = await currentTraveler();
  if (!traveler) redirect("/mis-viajes");
  const cancelled = await cancelPendingOnlineExcursion(id, traveler.googleSub);
  refresh();
  redirect("/mis-viajes?estadoExcursion=" + (cancelled ? "cancelada" : "cambio"));
}
