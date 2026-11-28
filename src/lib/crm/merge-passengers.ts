import { Prisma, type PrismaClient } from "@prisma/client";
import { recordAudit, type AuditActor } from "@/lib/audit/record";
import { contactFields, findPassengerMatches } from "./passenger-matches";

export async function mergePassengers(db: PrismaClient, actor: AuditActor, key: string, primaryId: string, versions: Map<string, string>) {
  const ids = [...versions.keys()];
  if (ids.length < 2 || !versions.has(primaryId)) return false;
  try {
    return await db.$transaction(async tx => {
      // Bloqueo en el mismo orden incluso si dos operadores eligen principales diferentes.
      await tx.$queryRaw`SELECT id FROM "Passenger" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
      const contacts = await tx.passenger.findMany({
        where: { OR: [{ id: { in: ids } }, { crmProfileId: { in: ids } }] }, select: contactFields
      });
      const group = findPassengerMatches(contacts).find(match => match.key === key);
      if (!group || group.candidates.length !== ids.length || !group.candidates.every(c => versions.get(c.id) === c.version)) return false;
      const sources = ids.filter(id => id !== primaryId);
      await tx.passenger.updateMany({
        where: { OR: [{ id: { in: sources } }, { crmProfileId: { in: sources } }] },
        data: { crmProfileId: primaryId }
      });
      await recordAudit(tx, {
        actor, action: "UPDATE", entity: "PASSENGER", entityId: primaryId,
        summary: `Unificó ${ids.length} fichas de pasajeros en el CRM.`,
        changes: { crmProfiles: { before: ids, after: primaryId } }
      });
      return true;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      // El SELECT FOR UPDATE devuelve el SQLSTATE original dentro de P2010.
      const lockConflict = error.code === "P2010" && error.meta?.code === "40001";
      if (lockConflict || error.code === "P2034") return false;
    }
    throw error;
  }
}
