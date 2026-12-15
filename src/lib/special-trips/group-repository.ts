import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { recordEntityAudit, type EntityAudit } from "@/lib/audit/entity";
import { airportFields, airportItem, eligibleAirport, specialFields, specialItem } from "./group";

export async function candidates(id: string, term: string, limit: number) {
  const trip = await prisma.specialTrip.findUniqueOrThrow({ where: { id }, select: { serviceDate: true, endDate: true } });
  const nearby = { gte: new Date(+trip.serviceDate - 7 * 86400000), lt: new Date(+(trip.endDate ?? trip.serviceDate) + 8 * 86400000) };
  const match = { contains: term, mode: "insensitive" as const };
  const [air, trips] = await Promise.all([
    prisma.airportReservationDetails.findMany({
      where: { ...eligibleAirport, voucherLink: null, ...(term ? { OR: [
        { referenceName: match }, { flightNumber: match }, { flight: { number: match } }, { pickupAddress: match },
        { reservation: { shortCode: { ...match, contains: term.replace(/[- ]/g, "") } } },
        { reservation: { passenger: { phone: match } } }
      ] } : { serviceDate: nearby }) },
      select: airportFields, orderBy: [{ serviceDate: "asc" }, { id: "asc" }], take: limit + 1
    }),
    prisma.specialTrip.findMany({
      where: { id: { not: id }, status: { not: "CANCELLED" }, voucherParent: null, voucherLinks: { none: {} },
        ...(term ? { OR: [{ client: match }, { destinationSearch: match }, { contactPhone: match }, { id: term }] }
          : { serviceDate: nearby }) },
      select: specialFields, orderBy: [{ serviceDate: "asc" }, { id: "asc" }], take: limit + 1
    })
  ]);
  return { items: [...air.slice(0, limit).map(airportItem), ...trips.slice(0, limit).map(specialItem)],
    more: air.length > limit || trips.length > limit };
}

export class GroupConflict extends Error {}

export async function updateGroup(id: string, previous: string[], next: string[], actor: EntityAudit["actor"]) {
  // Serializable también cubre dos operaciones simultáneas que intenten formar un ciclo A ↔ B.
  await prisma.$transaction(async tx => {
    const trip = await tx.specialTrip.findUnique({ where: { id }, select: {
      client: true, status: true, voucherParent: { select: { id: true } },
      voucherLinks: { select: { id: true, airportId: true, childId: true } }
    } });
    if (!trip || trip.voucherParent) throw new GroupConflict("Este viaje ya no está disponible como principal.");
    const links = new Map(trip.voucherLinks.map(l => [l.airportId ? "a:" + l.airportId : "t:" + l.childId, l.id]));
    if (links.size !== previous.length || previous.some(key => !links.has(key))) {
      throw new GroupConflict("Los vínculos cambiaron. Actualizá la ficha antes de continuar.");
    }
    const added = next.filter(key => !links.has(key));
    const air = added.filter(k => k.startsWith("a:")).map(k => k.slice(2));
    const children = added.filter(k => k.startsWith("t:")).map(k => k.slice(2));
    if ((added.length && trip.status === "CANCELLED") || children.includes(id) ||
        (air.length && await tx.airportReservationDetails.count({ where: {
          ...eligibleAirport, id: { in: air }, voucherLink: null
        } }) !== air.length) ||
        (children.length && await tx.specialTrip.count({ where: {
          id: { in: children }, status: { not: "CANCELLED" }, voucherParent: null, voucherLinks: { none: {} }
        } }) !== children.length)) {
      throw new GroupConflict("Algún servicio ya está agrupado o dejó de estar disponible. Revisá la selección.");
    }
    const removed = [...links].filter(([key]) => !next.includes(key)).map(([, linkId]) => linkId);
    if (removed.length) await tx.tripVoucherLink.deleteMany({ where: { parentId: id, id: { in: removed } } });
    if (added.length) await tx.tripVoucherLink.createMany({ data: [
      ...air.map(airportId => ({ parentId: id, airportId })),
      ...children.map(childId => ({ parentId: id, childId }))
    ] });
    await recordEntityAudit(tx, { actor, entity: "SPECIAL_TRIP", entityId: id, entityLabel: trip.client,
      summary: `Voucher · ${added.length} vinculadas y ${removed.length} desvinculadas`,
      before: { reservas: [...links.keys()].sort() }, after: { reservas: [...next].sort() }, json: ["reservas"] });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
