import { prisma } from "@/lib/db/prisma";
import { cobradoresDeReservas, type Cobrador } from "@/lib/accounting/caja-detalle";

export async function leerCobradores(reservas: string[]) {
  if (!reservas.length) return new Map<string, Cobrador>();
  const registros = await prisma.auditLog.findMany({
    where: { entity: "RESERVATION", entityId: { in: reservas },
      action: { in: ["PAYMENT_REGISTERED", "PAYMENT_APPROVED", "PAYMENT_REVERSED", "PAYMENT_REJECTED"] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { entityId: true, actorId: true, actorName: true, actorRole: true, action: true }
  });
  // Los enlaces de la orden firmada guardan el identificador del chofer, pero no su nombre.
  const ids = new Set(registros.flatMap(r => r.actorRole === "DRIVER" && r.actorId && !r.actorName?.trim() ? [r.actorId] : []));
  const personas = ids.size ? await prisma.user.findMany({
    where: { id: { in: [...ids] } }, select: { id: true, name: true, email: true }
  }) : [];
  return cobradoresDeReservas(registros, new Map(personas.map(p => [p.id, p.name?.trim() || p.email])));
}
