import { isAdminRole, isOfficeRole } from "@/lib/auth/roles";
import type { Prisma } from "@prisma/client";

export const aperturaCaja = "oficina-apertura";

export function puedeCerrarCaja(user: { id: string; role: string }, responsableId?: string | null) {
  return !!responsableId && (isAdminRole(user.role) || (isOfficeRole(user.role) && user.id === responsableId));
}

// Los cierres completos abarcan ambas monedas. Una entrega antigua de una sola
// moneda no alcanza para atribuir la responsabilidad de toda la caja.
export async function responsableCaja(db: Prisma.TransactionClient, hasta?: Date) {
  const createdAt = hasta ? { lt: hasta } : undefined;
  const cierre = await db.cashHandover.findFirst({
    where: { closingId: { not: null }, currency: "ARS", createdAt,
      OR: [{ cancelledAt: null }, ...(hasta ? [{ cancelledAt: { gte: hasta } }] : [])] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { recipientId: true, recipientName: true, receivedAt: true }
  });
  if (cierre) {
    const recibido = cierre.receivedAt && (!hasta || cierre.receivedAt < hasta);
    return { id: cierre.recipientId, nombre: cierre.recipientName, desde: cierre.receivedAt, pendiente: !recibido };
  }
  // Un cierre cancelado no cambia al responsable, incluso si lo hizo un administrador.
  const apertura = await db.auditLog.findFirst({
    where: { entity: "CASH_HANDOVER", entityId: aperturaCaja, action: "CREATE", createdAt },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { actorId: true, actorName: true, actorEmail: true, createdAt: true }
  });
  if (apertura) return { id: apertura.actorId, desde: apertura.createdAt, nombre: apertura.actorName || apertura.actorEmail || null, pendiente: false };
  // En cajas antiguas sin apertura registrada solo consta quién hizo la primera entrega.
  const primera = await db.cashHandover.findFirst({
    where: { closingId: { not: null }, currency: "ARS", createdAt, cancelledAt: { not: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { senderId: true, senderName: true }
  });
  return { id: primera?.senderId, desde: null, nombre: primera?.senderName ?? null, pendiente: false };
}

export async function bloquearCaja(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('office-cash-shift', 0))`;
}
/** Sin un inicio comprobable, no se delegan permisos sobre movimientos históricos. */
export function puedeCorregirMovimiento(actor: { id: string; role: string }, movimiento: { actorId: string; createdAt: Date },
  turno: Awaited<ReturnType<typeof responsableCaja>>) {
  if (turno.pendiente || (turno.desde && movimiento.createdAt < turno.desde)) return false;
  if (isAdminRole(actor.role)) return true;
  return actor.role === "SECRETARY" && actor.id === turno.id && actor.id === movimiento.actorId && !!turno.desde;
}
