"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertMesAbierto, mesDeFecha, nombreDelMes } from "@/lib/accounting/cierre";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { recordAudit, recordAuditBestEffort } from "@/lib/audit/record";
import { parseReservationPrice } from "@/lib/booking/admin-price";
import { normalizarMedioDePago } from "@/lib/booking/payment-methods";
import { cancelPendingOnlineExcursion } from "@/lib/excursions/online";
import { prisma } from "@/lib/db/prisma";
import { collectionCurrency, fullPaymentAmounts } from "@/lib/payments/currency";

export async function cobrarExcursionAction(code: string, totalCents: number, query: string, form: FormData) {
  const actor = await getCurrentReservationsUserOrRedirect();
  const regreso = (message: string) => {
    const params = new URLSearchParams(query);
    params.set("notice", message);
    redirect(`/admin/excursiones/planilla?${params}`);
  };

  const currency = collectionCurrency.safeParse(form.get("paymentCurrency"));
  const quoteCurrency = String(form.get("expectedCurrency") ?? "");
  const received = currency.success && fullPaymentAmounts({ currency: quoteCurrency, totalCents }, {
    currency: currency.data, amountCents: parseReservationPrice(String(form.get("paymentAmount") ?? "")) ?? undefined
  });
  if (!received || totalCents <= 0 || !Number.isInteger(totalCents)) {
    return regreso("Revisá la moneda y el importe recibido.");
  }
  const method = normalizarMedioDePago(String(form.get("method") ?? ""));
  const paidAt = new Date();
  const diaContable = new Date(argentinaDateKey(paidAt));
  const registered = await prisma.$transaction(async tx => {
    await assertMesAbierto(diaContable, tx);
    const result = await tx.excursionBooking.updateMany({
      where: { code, status: "PENDING_PAYMENT", totalCents, currency: quoteCurrency },
      data: { status: "CONFIRMED", paidAt, paidAmountCents: received.amountCents,
        paidCurrency: received.currency, paymentMethod: method }
    });
    if (!result.count) return false;
    const booking = await tx.excursionBooking.findUniqueOrThrow({ where: { code }, select: { id: true, shortCode: true } });
    await recordAudit(tx, {
      actor, entity: "EXCURSION", entityId: booking.id, entityLabel: booking.shortCode, action: "PAYMENT_REGISTERED",
      summary: "Cobro de excursión registrado.",
      changes: { amountCents: { before: null, after: received.amountCents }, currency: { before: null, after: received.currency } }
    });
    return true;
  }, { isolationLevel: "Serializable" }).catch(error => {
    return regreso(error instanceof Error && error.message.startsWith(nombreDelMes(mesDeFecha(diaContable)))
      ? error.message : "No pudimos registrar el cobro. Intentá nuevamente.");
  });
  if (registered) {
    for (const path of ["/admin/excursiones/planilla", "/admin/contabilidad", "/admin/contabilidad/caja", "/admin/reportes"]) revalidatePath(path);
  }
  regreso(registered ? "Cobro registrado." : "La venta cambió. Revisá el precio y el estado del pago.");
}

export async function cancelarReservaWebExcursion(id: string, query: string, _form: FormData) {
  const actor = await getCurrentReservationsUserOrRedirect();
  const cancelled = await cancelPendingOnlineExcursion(id);
  if (cancelled) {
    const booking = await prisma.excursionBooking.findUnique({ where: { id }, select: { shortCode: true, code: true } });
    await recordAuditBestEffort(prisma, {
      actor, action: "CANCEL", entity: "EXCURSION", entityId: id, entityLabel: booking?.shortCode ?? null,
      summary: "Oficina canceló una reserva web sin pagar: se liberaron los lugares y el cupón."
    });
  }
  for (const path of ["/admin/excursiones/planilla", "/mis-viajes", "/mis-viajes/excursiones", "/admin/reservas/calificaciones"]) revalidatePath(path);
  const params = new URLSearchParams(query);
  params.set("notice", cancelled ? "Reserva web cancelada. Se liberaron los lugares y el cupón si lo tenía." : "La reserva cambió o la salida ya comenzó.");
  redirect(`/admin/excursiones/planilla?${params}`);
}
