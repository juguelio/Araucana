"use server";

import { collectionCurrency } from "@/lib/payments/currency";
import { parseReservationPrice, reservationPriceCents, reservationPriceError } from "@/lib/booking/admin-price";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { bookingLocationsSchema } from "@/lib/booking/map-locations";
import { optionalPassengerEmailSchema, passengerEmailSchema } from "@/lib/booking/passenger-email";
import { z } from "zod";
import { errorState, type AdminFormState } from "@/app/admin/form-state";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isPrivateReservationCode, createReservationShortCode } from "@/lib/booking/codes";
import { passengerDocumentError, normalizePassengerDocument, normalizePassengerPhone } from "@/lib/booking/passenger-contact";
import { ExcursionError } from "@/lib/excursions/validation";
import { createExcursionBooking, InvalidSurveyCoupon, quoteExcursionCoupon } from "@/lib/excursions/booking-repository";
import { readForAudit, recordEntityAuditAfterCommit } from "@/lib/audit/entity";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";

/**
 * Alta manual de una venta de excursión (issue #110). El cliente lo pidió textual: las agencias no
 * entran al sistema, «eso va a ser una carga manual nuestra» y hay que poder registrar de qué agencia
 * viene para que salga en la planilla.
 */

const ventaSchema = z.object({
  excursionId: z.string().min(1, "Elegí la excursión."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ingresá la fecha de la salida."),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Ingresá la hora de la salida."),
  firstName: z.string().trim().min(2, "Ingresá el nombre del pasajero."),
  lastName: z.string().trim().min(2, "Ingresá el apellido del pasajero."),
  email: optionalPassengerEmailSchema.default(""),
  phone: z.string(),
  documentType: z.string().trim().min(1, "Seleccioná el tipo de documento."),
  documentId: z.string(),
  passengerCount: z.coerce.number().min(1, "Tiene que ser al menos un lugar.").pipe(z.int32()),
  total: reservationPriceCents,
  currency: collectionCurrency.optional(),
  referredBy: z.string().trim().max(120, "El origen puede tener hasta 120 caracteres.").optional().default(""),
  notes: z.string().trim().max(400, "La nota puede tener hasta 400 caracteres.").optional().default("")
});

export async function consultarCuponExcursion(code: string, email: string, amount: string) {
  await getCurrentReservationsUserOrRedirect();
  if (typeof code !== "string" || !/^EX-[0-9A-F]{16}$/i.test(code.trim()))
    return { ok: false, message: "Ingresá el código completo que figura en Mis viajes." } as const;
  if (!passengerEmailSchema.safeParse(email).success)
    return { ok: false, message: "Ingresá el email del titular del cupón en los datos del pasajero." } as const;
  const subtotal = typeof amount === "string" ? parseReservationPrice(amount) : null;
  if (!subtotal) return { ok: false, message: "Ingresá el importe de la excursión antes del descuento." } as const;
  try {
    const { percent, subtotalCents, discountCents, totalCents } = await quoteExcursionCoupon(code, email, subtotal);
    return { ok: true, percent, subtotalCents, discountCents, totalCents } as const;
  } catch (error) {
    if (error instanceof InvalidSurveyCoupon) return { ok: false, message: error.message } as const;
    throw error;
  }
}

function abrirVentaGuardada(date: string, shortCode: string): never {
  revalidatePath("/admin/reservas/nueva");
  revalidatePath("/admin/excursiones/planilla");
  redirect(`/admin/excursiones/planilla?date=${date}&notice=${encodeURIComponent(`Venta ${shortCode} registrada`)}`);
}

export async function crearVentaDeExcursionAction(bookingCode: string, _state: AdminFormState, form: FormData): Promise<AdminFormState> {
  const actor = await getCurrentReservationsUserOrRedirect();
  if (!isPrivateReservationCode(bookingCode)) return errorState("Volvé a abrir el formulario de venta.");

  let value: unknown;
  try {
    value = JSON.parse(String(form.get("locations") ?? "{}"));
  } catch {
    return errorState("Revisá los puntos del recorrido.", { locations: "Las ubicaciones son inválidas." });
  }
  const locations = bookingLocationsSchema.safeParse(value);
  if (!locations.success) return errorState("Revisá los puntos del recorrido.", {
    locations: "Elegí cada lugar de la lista o confirmalo en el mapa."
  });

  const parsed = ventaSchema.safeParse({
    excursionId: form.get("excursionId"),
    date: form.get("date"),
    time: form.get("time"),
    firstName: form.get("firstName"),
    lastName: form.get("lastName"),
    email: form.get("email") ?? "",
    phone: form.get("phone"),
    documentType: form.get("documentType"),
    documentId: form.get("documentId"),
    passengerCount: form.get("passengerCount"),
    total: parseReservationPrice(String(form.get("total") ?? "")),
    currency: form.get("currency") ?? undefined,
    referredBy: form.get("referredBy") ?? "",
    notes: form.get("notes") ?? ""
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const campo = issue.path.join(".");
      if (campo && !fieldErrors[campo]) fieldErrors[campo] = issue.message;
    }
    if (fieldErrors.total) fieldErrors.total = reservationPriceError;
    return errorState("Revisá los campos marcados.", fieldErrors);
  }

  const data = parsed.data;
  const documentoError = passengerDocumentError(data.documentType, data.documentId);
  if (documentoError) return errorState("Revisá los campos marcados.", { documentId: documentoError });

  const telefono = normalizePassengerPhone(data.phone);
  if (!telefono) return errorState("Revisá los campos marcados.", { phone: "Ingresá un teléfono válido." });

  const departureAt = new Date(`${data.date}T${data.time}:00.000-03:00`);
  if (Number.isNaN(departureAt.getTime())) {
    return errorState("Revisá los campos marcados.", { date: "La fecha y la hora de salida no son válidas." });
  }

  const surveyCoupon = String(form.get("surveyCoupon") ?? "").trim().toUpperCase();
  let creada;
  try {
    creada = await createExcursionBooking({
      excursionId: data.excursionId,
      departureAt,
      passengerCount: data.passengerCount,
      totalCents: data.total,
      surveyCoupon,
      currency: data.currency,
      referredBy: data.referredBy,
      notes: data.notes,
      locations: locations.data,
      code: bookingCode,
      shortCode: createReservationShortCode(),
      passenger: {
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        phone: telefono,
        documentType: data.documentType,
        documentId: normalizePassengerDocument(data.documentType, data.documentId)
      }
    });
  } catch (error) {
    if (error instanceof InvalidSurveyCoupon || (error && typeof error === "object" && "code" in error && error.code === "P2002")) {
      const saved = await prisma.excursionBooking.findUnique({ where: { code: bookingCode }, select: { shortCode: true, departureAt: true } });
      if (saved) return abrirVentaGuardada(argentinaDateKey(saved.departureAt), saved.shortCode);
    }
    if (error instanceof InvalidSurveyCoupon) return errorState(error.message, { surveyCoupon: error.message });
    if (error instanceof ExcursionError) return errorState(error.message);
    return errorState("No pudimos guardar la venta. Intentá nuevamente.");
  }
  const excursion = await readForAudit(() => prisma.excursion.findUnique({ where: { id: data.excursionId }, select: { name: true } }));
  await recordEntityAuditAfterCommit(prisma, {
    actor, entity: "EXCURSION", entityLabel: `${excursion?.name ?? "Excursión"} · venta ${creada.shortCode}`,
    summary: `Venta de excursión registrada para ${data.firstName} ${data.lastName}.`,
    after: {
      departureAt, passengerCount: data.passengerCount, totalCents: creada.totalCents, ...(surveyCoupon && { descuentoCentavos: data.total - creada.totalCents }), currency: creada.currency,
      referredBy: data.referredBy || null, notes: data.notes || null
    }
  });

  abrirVentaGuardada(data.date, creada.shortCode);
}
