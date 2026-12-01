import { prisma } from "@/lib/db/prisma";
import { conflictKey, driverConflicts, fleetConflicts, lockFleet, recordAcceptance } from "@/lib/special-trips/conflicts";
import { recordScheduleAudit } from "@/lib/audit/schedule";
import type { AuditActor } from "@/lib/audit/record";

/** Crea la salida (o agrega todas las parejas a una salida del tablero) en una transacción. */
export async function createScheduleCrew(actor: AuditActor & { id: string }, data: {
  routeId: string; departureAt: Date; arrivalAt: Date; status: string;
}, crew: { vehicleId: string; driverId: string }[], confirmation: string, existingId?: string, board = false) {
  if (crew.some(p => !p.vehicleId)) return { error: "Elegí una nave para cada chofer." };
  return prisma.$transaction(async tx => {
    if (existingId) await tx.$queryRaw`SELECT id FROM "Schedule" WHERE id = ${existingId} FOR UPDATE`;
    const existing = existingId ? await tx.schedule.findUnique({ where: { id: existingId }, include: { extraUnits: true } }) : null;
    if (existingId && (!existing || !crew.length || +existing.departureAt !== +data.departureAt || existing.routeId !== data.routeId)) return { error: "Revisá la salida que ya existe a esa hora." };
    const vehicles = crew.map(p => p.vehicleId);
    const drivers = crew.flatMap(p => p.driverId || []);
    if (existing && [existing, ...existing.extraUnits].some(u => (u.vehicleId && vehicles.includes(u.vehicleId)) || (u.driverId && drivers.includes(u.driverId)))) return { error: "Una de las naves o choferes ya está en esa salida." };
    await lockFleet(tx, vehicles);
    for (const id of [...new Set(drivers)].sort()) await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR NO KEY UPDATE`;
    if (vehicles.length && await tx.vehicle.count({ where: { id: { in: vehicles }, isActive: true } }) !== vehicles.length) return { error: "Elegí naves activas." };
    if (drivers.length && await tx.user.count({ where: { id: { in: drivers }, role: "DRIVER", isActive: true } }) !== drivers.length) return { error: "Elegí choferes activos." };
    const interval = { startsAt: data.departureAt, endsAt: existing?.arrivalAt ?? data.arrivalAt };
    const conflicts = data.status === "CLOSED" ? [] : (await Promise.all([
      ...vehicles.map(vehicleId => fleetConflicts(tx, { ...interval, vehicleId }, undefined, existingId)),
      ...drivers.map(driverId => driverConflicts(tx, { ...interval, driverId }))
    ])).flat();
    if (board && conflicts.some(c => !c.possible)) return { error: "La nave o el chofer está ocupado en ese horario." };
    const expected = conflictKey(conflicts, [data, crew, existingId]);
    if (conflicts.length && expected !== confirmation) return { conflicts, confirmation: expected };
    const [primary, ...rest] = crew.map(p => ({ vehicleId: p.vehicleId, driverId: p.driverId || null }));
    const extras = existing?.vehicleId ? crew.map(p => ({ vehicleId: p.vehicleId, driverId: p.driverId || null })) : rest;
    const extraUnits = { create: extras };
    const saved = existing ? await tx.schedule.update({ where: { id: existing.id }, data: { ...(existing.vehicleId ? {} : primary), extraUnits } })
      : await tx.schedule.create({ data: { routeId: data.routeId, departureAt: data.departureAt, arrivalAt: data.arrivalAt, status: data.status, ...primary, extraUnits } });
    await recordAcceptance(tx, "PUBLIC", saved.id, actor.id, conflicts);
    await recordScheduleAudit(tx, actor, existing ? "Naves sumadas a la salida." : "Salida creada.", existing, { ...saved, extraUnits: [...(existing?.extraUnits ?? []), ...extras] });
    return { id: saved.id };
  });
}
