import { recordEntityAudit } from "@/lib/audit/entity";
import type { AuditActor } from "@/lib/audit/record";
import { publicServiceRouteWhere } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";

export function removePublicServiceRoute(id: string, actor?: AuditActor | null, auditSuffix = "") {
  return prisma.$transaction(async (tx) => {
    // Una reserva directa puede darse de alta mientras se pide la baja. El bloqueo de la
    // ruta serializa su clave foránea con la decisión de archivar o borrar.
    await tx.$queryRaw`SELECT id FROM "TravelRoute" WHERE id = ${id} FOR UPDATE`;
    const where = { id, ...publicServiceRouteWhere };
    const route = await tx.travelRoute.findUnique({ where });
    if (!route) return null;

    const hasReservation = await tx.reservation.findFirst({
      where: { OR: [{ routeId: id }, { schedule: { routeId: id } }] },
      select: { id: true }
    });
    const audit = { actor, entity: "ROUTE" as const, entityId: id, entityLabel: `${route.from} → ${route.to}` };

    if (hasReservation) {
      await tx.travelRoute.update({ where, data: { isActive: false } });
      const closed = await tx.schedule.updateMany({ where: { routeId: id, status: { not: "CLOSED" } }, data: { status: "CLOSED" } });
      await recordEntityAudit(tx, {
        ...audit, action: "UPDATE",
        summary: `Ruta archivada porque ya tenía reservas. Se cerraron ${closed.count} salidas${auditSuffix}.`,
        before: { isActive: route.isActive }, after: { isActive: false },
        extra: closed.count ? { closedSchedules: { before: 0, after: closed.count } } : undefined
      });
      return { archived: true, slug: route.slug };
    }

    await tx.travelRoute.delete({ where });
    await recordEntityAudit(tx, { ...audit, summary: `Ruta borrada${auditSuffix}.`, before: route, json: ["stops"] });
    return { archived: false, slug: route.slug };
  });
}
