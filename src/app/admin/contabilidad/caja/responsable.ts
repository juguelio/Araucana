import type { Prisma } from "@prisma/client";

export const aperturaCaja = "oficina-apertura";

// Los cierres completos abarcan ambas monedas. Una entrega antigua de una sola
// moneda no alcanza para atribuir la responsabilidad de toda la caja.
export async function responsableCaja(db: Prisma.TransactionClient, hasta?: Date) {
  const createdAt = hasta ? { lt: hasta } : undefined;
  const cierre = await db.cashHandover.findFirst({
    where: { closingId: { not: null }, currency: "ARS", createdAt },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { senderId: true, recipientId: true, senderName: true, recipientName: true, receivedAt: true, cancelledAt: true }
  });
  if (cierre) {
    const cancelado = cierre.cancelledAt && (!hasta || cierre.cancelledAt < hasta);
    const recibido = cierre.receivedAt && (!hasta || cierre.receivedAt < hasta);
    return { id: cancelado ? cierre.senderId : cierre.recipientId, nombre: cancelado ? cierre.senderName : cierre.recipientName, pendiente: !cancelado && !recibido };
  }
  const apertura = await db.auditLog.findFirst({
    where: { entity: "CASH_HANDOVER", entityId: aperturaCaja, action: "CREATE", createdAt },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { actorId: true, actorName: true, actorEmail: true }
  });
  return { id: apertura?.actorId, nombre: apertura?.actorName || apertura?.actorEmail || null, pendiente: false };
}

export async function bloquearCaja(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('office-cash-shift', 0))`;
}
