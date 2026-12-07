import { prisma } from "@/lib/db/prisma";
import { recordAuditBestEffort } from "@/lib/audit/record";
import { withShortCode } from "@/lib/audit/reservation";

/**
 * Confirma las reservas de aeropuerto que tienen el pago aprobado y quedaron en `PENDING_PAYMENT`.
 *
 * Toda reserva nace impaga. Si el pago se acreditó —transferencia validada, Mercado Pago, lo que
 * sea— la reserva tiene que decir «confirmada» sin que nadie se acuerde de apretar el botón: el
 * pago manda. Corre en el sync, que es el único proceso que pasa todos los días sin que nadie lo
 * pida.
 *
 * **No cancela nada.** Hasta el 7-dic este proceso también cancelaba las reservas impagas cuyo
 * vuelo había pasado más de 12 h. El cliente lo reportó como reservas canceladas «sin
 * justificación»: la cancelación la hacía el sistema, sin motivo y sin persona. Las impagas que ya
 * no viajan quedan abiertas para que la oficina decida —cancelarlas con su motivo, cobrarlas o
 * confirmarlas igual— y así toda cancelación tiene a alguien detrás.
 *
 * `DOCUMENTATION_PENDING` no se toca: ahí el pago ya se resolvió y falta la documentación.
 */

export type ReservasConfirmadas = {
  confirmadas: number;
};

export async function confirmarReservasPagadas(): Promise<ReservasConfirmadas> {
  const abiertas = await prisma.reservation.findMany({
    where: {
      status: "PENDING_PAYMENT",
      airportDetails: { isNot: null },
      payment: { isNot: null }
    },
    select: {
      id: true,
      code: true,
      shortCode: true,
      payment: { select: { status: true } }
    }
  });

  const confirmar = abiertas.filter((reserva) => reserva.payment?.status === "APPROVED");

  if (confirmar.length > 0) {
    await prisma.reservation.updateMany({
      where: { id: { in: confirmar.map((reserva) => reserva.id) } },
      data: { status: "CONFIRMED" }
    });
  }

  // Lo hace el sistema sin que nadie lo pida: cada reserva que cambia de estado queda con su fila.
  for (const reserva of confirmar) {
    await recordAuditBestEffort(prisma, {
      actor: null, action: "CONFIRM", entity: "RESERVATION", entityId: reserva.id, entityLabel: reserva.code,
      summary: withShortCode("Reserva confirmada automáticamente: el pago ya estaba aprobado.", reserva.shortCode),
      changes: { status: { before: "PENDING_PAYMENT", after: "CONFIRMED" } }
    });
  }

  return { confirmadas: confirmar.length };
}
