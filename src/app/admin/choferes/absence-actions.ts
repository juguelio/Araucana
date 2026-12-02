"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentDriverManagerOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { absenceDate, absenceKinds } from "@/lib/driver/absences";
import { fechaUTC } from "@/lib/school-runs/week";

export async function saveDriverAbsence(driverId: string, form: FormData) {
  await getCurrentDriverManagerOrRedirect();
  const field = (key: string) => String(form.get(key) ?? "");
  const operation = field("operation");
  const absenceId = field("absenceId");
  const kind = field("kind");
  const from = field("from");
  const to = field("to");
  const path = `/admin/choferes/${encodeURIComponent(driverId)}`;
  const done = (notice: string) => redirect(`${path}?${new URLSearchParams({ notice })}#ausencias`);

  if (operation === "create" && (!absenceKinds.some(({ value }) => value === kind) || !fechaUTC(from) || !fechaUTC(to) || from > to)) {
    done("Elegí un tipo de ausencia y un rango de fechas válido.");
  }

  const notice = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${driverId} FOR NO KEY UPDATE`;
    const driver = await tx.user.findFirst({ where: { id: driverId, role: "DRIVER" }, select: { id: true } });
    if (!driver) return "No se encontró el chofer.";
    // Las asignaciones serializables verifican la versión del chofer al tomar este mismo bloqueo.
    if (operation === "create") {
      await tx.driverAbsence.create({
        data: { driverId, kind, fromDate: absenceDate(from), toDate: absenceDate(to), approved: kind !== "REQUEST" }
      });
      if (kind !== "REQUEST") await tx.user.update({ where: { id: driverId }, data: { updatedAt: new Date() } });
      return kind === "REQUEST" ? "Solicitud registrada como pendiente." : "Ausencia registrada.";
    }
    if (operation === "approve") {
      const result = await tx.driverAbsence.updateMany({
        where: { id: absenceId, driverId, kind: "REQUEST", approved: false }, data: { approved: true }
      });
      if (result.count) await tx.user.update({ where: { id: driverId }, data: { updatedAt: new Date() } });
      return result.count ? "Solicitud aprobada." : "La solicitud ya cambió.";
    }
    if (operation === "remove") {
      const result = await tx.driverAbsence.deleteMany({ where: { id: absenceId, driverId } });
      return result.count ? "Ausencia quitada." : "La ausencia ya cambió.";
    }
    return "No se reconoció la operación.";
  });

  revalidatePath(path);
  revalidatePath("/admin/choferes");
  revalidatePath("/admin/choferes/calendario");
  done(notice);
}
