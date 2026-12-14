"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit/record";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";

export async function guardarGuardaNocturna(id: string, anterior: string | null, form: FormData) {
  const actor = await getCurrentOfficeUserOrRedirect();
  const value = form.get("overnightDriverId");
  const path = `/admin/naves/${encodeURIComponent(id)}`;
  const done = (notice: string) => redirect(`${path}?${new URLSearchParams({ notice })}#guarda-nocturna`);
  if (typeof value !== "string") return done("Elegí un chofer para guardar la asignación.");
  const driverId = value || null;
  let notice: string;
  try {
    notice = await prisma.$transaction(async (tx) => {
      const nave = await tx.vehicle.findUnique({
        where: { id }, select: { name: true, internalNumber: true, overnightDriverId: true, overnightDriver: { select: { name: true, email: true } } }
      });
      if (!nave) return "No se encontró la nave.";
      if (nave.overnightDriverId !== anterior) return "La asignación cambió. Revisá quién tiene la nave antes de guardar.";
      if (nave.overnightDriverId === driverId) return "La asignación ya estaba guardada.";
      const driver = driverId ? await tx.user.findFirst({
        where: { id: driverId, role: "DRIVER", isActive: true },
        select: { name: true, email: true }
      }) : null;
      if (driverId && !driver) return "Elegí un chofer con cuenta activa.";
      const result = await tx.vehicle.updateMany({ where: { id, overnightDriverId: anterior }, data: { overnightDriverId: driverId } });
      if (!result.count) return "La asignación cambió. Revisá quién tiene la nave antes de guardar.";
      await recordAudit(tx, {
        actor, action: "UPDATE", entity: "VEHICLE", entityId: id, entityLabel: nave.internalNumber ?? nave.name,
        summary: driver ? "Guarda nocturna de la nave asignada." : "Guarda nocturna de la nave liberada.",
        changes: { overnightDriver: { before: nave.overnightDriver?.name || nave.overnightDriver?.email || null, after: driver?.name || driver?.email || null } }
      });
      return driver ? "Guarda nocturna guardada." : "Guarda nocturna liberada.";
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return done("Este chofer ya tiene otra nave en guarda nocturna. Liberala antes de reasignar.");
    }
    throw error;
  }
  revalidatePath(path);
  revalidatePath("/admin/choferes/[id]", "page");
  revalidatePath("/admin/usuarios/[id]", "page");
  return done(notice);
}
