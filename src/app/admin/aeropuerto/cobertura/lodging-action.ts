"use server";

import { revalidatePath } from "next/cache";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { recordEntityAudit } from "@/lib/audit/entity";
import { catalogueLodgings, municipalLodgingSuggestion } from "@/lib/airport/lodging-catalogue";
import { lodgingKey, pointSchema, savedPoint } from "@/lib/airport/lodging-points";
import type { PickupPoint } from "@/lib/airport/pickup-zone";

export async function saveLodgingPoint(id: string, previous: PickupPoint | null, point: PickupPoint) {
  const actor = await getCurrentAdminOrRedirect();
  const item = catalogueLodgings.find(entry => entry.id === id);
  if (!item || !pointSchema.safeParse(point).success) return { error: "Revisá el alojamiento y el punto." };
  const key = lodgingKey(id);
  const value = JSON.stringify({ name: item.name, address: item.address, point });
  const result = await prisma.$transaction(async tx => {
    const row = await tx.appSetting.findUnique({ where: { key } });
    const before = savedPoint(id, row?.value) ?? municipalLodgingSuggestion(item).point;
    const conflict = { error: "El punto cambió en otra sesión. Recargá la página antes de editar." };
    if (JSON.stringify(previous) !== JSON.stringify(before)) return conflict;
    const data = { value, updatedBy: actor.id };
    const written = row
      ? await tx.appSetting.updateMany({ where: { key, value: row.value }, data })
      : await tx.appSetting.createMany({ data: [{ key, ...data }], skipDuplicates: true });
    if (!written.count) return conflict;
    await recordEntityAudit(tx, {
      actor, action: "UPDATE", entity: "AIRPORT", entityId: key, entityLabel: item.name,
      summary: "Entrada del alojamiento actualizada en el catálogo.",
      before: { punto: before?.join(", ") ?? null }, after: { punto: point.join(", ") }
    });
    return { error: null };
  });
  if (!result.error) revalidatePath("/admin/aeropuerto/cobertura");
  return result;
}
