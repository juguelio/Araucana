"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { collectionCurrency, fullPaymentAmounts } from "@/lib/payments/currency";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { recordAudit } from "@/lib/audit/record";
import { rangoDelDia } from "@/lib/airport/booking";
import { getAirportServiceOrderBlocks } from "@/lib/airport/service-order-data";
import { leerTokenDeOrden } from "@/lib/airport/service-order-link";
import { canCorrectManualPayment, canRegisterManualPayment } from "@/lib/booking/admin-price";
import { esMedioDeCobroDelChofer, MEDIOS_DE_PAGO_NOMBRES } from "@/lib/booking/payment-methods";

const destino = z.union([
  z.object({ token: z.string().min(1).max(2048), reservationId: z.string().min(1).max(128) }),
  z.object({ date: z.iso.date(), code: z.string().min(1).max(64) })
]);
const schema = z.object({
  destino, previousMethod: z.string().optional(), operation: z.enum(["register", "edit"]), method: z.enum(["", ...MEDIOS_DE_PAGO_NOMBRES]),
  amountCents: z.int32().positive(), currency: z.string().min(1).max(8),
  paymentCurrency: collectionCurrency.optional(), paymentAmountCents: z.int32().positive().optional()
});

export async function guardarFormaDePagoAction(input: z.input<typeof schema>): Promise<{ error?: string; ok?: string }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: "Revisá los datos del cobro." };
  const { destino, operation, method, amountCents, currency, paymentCurrency, paymentAmountCents } = parsed.data;
  const link = "token" in destino ? leerTokenDeOrden(destino.token) : null;
  const noAutorizado = { error: "Esta orden ya no permite registrar el cobro de ese pasajero." };
  if ("token" in destino && (!link?.collectionDriver || !link.flight || !link.vehicle || operation !== "register")) return noAutorizado;
  const actor = "code" in destino ? await getCurrentReservationsUserOrRedirect() : { id: link!.collectionDriver, role: "DRIVER" };
  if (operation === "register" && (!method || ("token" in destino && !esMedioDeCobroDelChofer(method)))) {
    return { error: "Elegí una forma de pago disponible para registrar el cobro." };
  }
  const date = "date" in destino ? destino.date : link!.date;
  const { desde, hasta } = rangoDelDia(date);
  try {
    const result = await prisma.$transaction(async (tx) => {
      if ("token" in destino && link) {
        const { blocks } = await getAirportServiceOrderBlocks(date, link.flight, {}, tx);
        const autorizado = blocks.some(block => block.flightIds.includes(link.flight!) &&
          block.vehicle?.assignmentId === link.vehicle && block.vehicle?.driverId === link.collectionDriver &&
          block.passengers.some(p => p.reservationId === destino.reservationId && p.amountCents > 0));
        if (!autorizado) return noAutorizado;
      }
      const reserva = await tx.reservation.findFirst({
        where: {
          ...("code" in destino ? { code: destino.code } : { id: destino.reservationId }),
          bookingMode: "AIRPORT", status: { not: "CANCELLED" },
          airportDetails: { is: { serviceDate: { gte: desde, lt: hasta } } }
        },
        select: { id: true, code: true, status: true, totalCents: true, currency: true,
          payment: { select: { method: true, provider: true, status: true, amountCents: true, currency: true, appliedCents: true } } }
      });
      if (!reserva || reserva.totalCents !== amountCents || reserva.currency !== currency) {
        return { error: "Los datos de la reserva cambiaron. Recargá la orden antes de registrar el cobro." };
      }
      const { payment } = reserva;
      const metodo = method || null;
      const corregible = canCorrectManualPayment(reserva.status, payment);
      const success = { code: reserva.code, ok: operation === "edit" ? "Forma de pago guardada." : "Cobro registrado." };
      const received = fullPaymentAmounts(reserva, { currency: paymentCurrency, amountCents: paymentAmountCents });
      if (operation === "register" && !received) return { error: "Ingresá el importe recibido en la moneda elegida." };
      if (corregible && payment?.method === metodo && (operation === "edit" ||
          (payment.currency === received?.currency && payment.amountCents === received?.amountCents))) return success;
      if (operation === "register") {
        if (!canRegisterManualPayment(reserva.status, reserva.totalCents, payment)) {
          return { error: "La reserva ya no admite un cobro. Recargá la orden para ver el pago actual." };
        }
        const data = { ...received!, approvedAt: new Date(), method: metodo, status: "APPROVED" };
        await tx.payment.upsert({
          where: { reservationId: reserva.id }, update: data,
          create: { reservationId: reserva.id, provider: "MANUAL", ...data }
        });
      } else {
        if (!corregible) return { error: "La reserva no tiene un pago manual que se pueda modificar." };
        if ((payment?.method?.trim() ?? "") !== parsed.data.previousMethod) {
          return { error: "La forma de pago cambió en otra sesión. Revisá el pago actualizado antes de corregirlo." };
        }
        await tx.payment.update({ where: { reservationId: reserva.id }, data: { method: metodo } });
      }
      await recordAudit(tx, {
        actor, entity: "RESERVATION", entityId: reserva.id, entityLabel: reserva.code,
        action: operation === "register" ? "PAYMENT_REGISTERED" : "UPDATE",
        summary: operation === "edit" ? "Forma de pago corregida en la orden de servicio."
          : link ? "Cobro registrado desde el enlace de la orden del chofer." : "Cobro registrado desde la orden de servicio.",
        changes: { "payment.method": { before: payment?.method ?? null, after: metodo },
          ...(operation === "register" ? { "payment.status": { before: payment?.status ?? null, after: "APPROVED" },
            "payment.amountCents": { before: payment?.amountCents ?? null, after: received?.amountCents },
            "payment.currency": { before: payment?.currency ?? null, after: received?.currency } } : {}) }
      });
      return success;
    }, { isolationLevel: "Serializable" });

    if ("error" in result) return { error: result.error };
    const { code } = result;
    for (const path of ["/admin/aeropuerto/orden-de-servicio/ver", "/admin/reservas", `/admin/reservas/${code}`,
      `/admin/reservas/${code}/editar`, `/admin/reservas/${code}/pago`, `/reservas/${code}`, "/admin/contabilidad", "/admin/reportes", "/chofer"]) {
      revalidatePath(path);
    }
    revalidatePath("/orden/[token]", "page");
    return { ok: result.ok };
  } catch {
    return { error: "No se pudo guardar el cobro. Recargá la orden y volvé a intentar." };
  }
}
