"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { fechaUTC } from "@/lib/school-runs/week";

const entrada = z.object({
  id: z.uuid(), tipo: z.enum(["naves", "choferes"]), recurso: z.string().min(1).max(128),
  mensaje: z.string().trim().min(1).max(300), fecha: z.iso.date()
});
export async function crearAlerta(form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const datos = entrada.safeParse(Object.fromEntries(form));
  if (!datos.success) return "Revisá el recurso, la fecha y el detalle de la alerta.";
  const { id, tipo, recurso, mensaje, fecha } = datos.data;
  const esNave = tipo === "naves";
  const activo = esNave ? await prisma.vehicle.findFirst({ where: { id: recurso, isActive: true, kind: { not: "UTILITARIO" } }, select: { id: true } })
    : await prisma.user.findFirst({ where: { id: recurso, role: "DRIVER", isActive: true }, select: { id: true } });
  if (!activo) return "El recurso ya no está disponible. Elegí otro.";
  await prisma.panelAlert.createMany({ data: [{ id, vehicleId: esNave ? recurso : null, driverId: esNave ? null : recurso,
    message: mensaje, fromDay: fechaUTC(fecha)!, createdById: actor.id }], skipDuplicates: true });
  revalidatePath("/admin");
  return null;
}

export async function resolverAlerta(id: string) {
  const actor = await getCurrentAdminOrRedirect();
  if (!z.uuid().safeParse(id).success) return;
  await prisma.panelAlert.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: new Date(), resolvedById: actor.id } });
  revalidatePath("/admin");
}

const lote = z.array(z.uuid()).min(1).max(200);

/**
 * Resuelve de una vez todas las alertas cargadas a mano que la oficina tiene a la vista. Los papeles
 * vencidos y las ausencias no entran: no son filas, se derivan del estado de la nave o del chofer.
 */
export async function resolverAlertas(ids: string[]): Promise<number> {
  const actor = await getCurrentAdminOrRedirect();
  const datos = lote.safeParse(ids);
  if (!datos.success) return 0;
  const { count } = await prisma.panelAlert.updateMany({
    where: { id: { in: datos.data }, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedById: actor.id }
  });
  revalidatePath("/admin");
  return count;
}
