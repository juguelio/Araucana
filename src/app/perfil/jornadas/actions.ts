"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { EMPLOYEE_CALENDAR_PATH, EMPLOYEE_REPORT_PATH } from "@/lib/admin/employee-calendar";
import { recordAudit } from "@/lib/audit/record";
import { prisma } from "@/lib/db/prisma";
import { localDateKey } from "@/lib/operations/day-board";
import { fechaUTC } from "@/lib/school-runs/week";
import { getActiveEmployeeAccount } from "./employee-account";

export async function saveOwnWorkday(form: FormData) {
  const actor = await getActiveEmployeeAccount();
  const date = String(form.get("date") ?? "");
  const activity = String(form.get("activity") ?? "").trim();
  const vehicleId = actor.role === "DRIVER" ? String(form.get("vehicleId") ?? "") || null : null;
  const done = (notice: string) => redirect(`${EMPLOYEE_REPORT_PATH}?${new URLSearchParams({ notice, ...(fechaUTC(date) ? { fecha: date } : {}) })}`);
  if (!fechaUTC(date) || date > localDateKey(new Date()) || !activity || activity.length > 500) {
    return done("Elegí una fecha hasta hoy e ingresá la actividad realizada.");
  }
  const notice = await prisma.$transaction(async (tx) => {
    // La ficha se resuelve por la cuenta autenticada y se bloquea mientras se registra el día.
    const [employee] = await tx.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT id, name FROM "Employee" WHERE "userId" = ${actor.id} FOR NO KEY UPDATE
    `;
    if (!employee) return "Tu cuenta todavía tiene pendiente la vinculación a una ficha.";
    if (vehicleId && !await tx.vehicle.findFirst({ where: { id: vehicleId, isActive: true }, select: { id: true } })) {
      return "Elegí una nave que esté activa.";
    }
    const changed = await tx.$executeRaw`
      INSERT INTO "EmployeeDay" ("employeeId", "date", status, "sourceActivity", "vehicleId", "reportedByEmployee")
      VALUES (${employee.id}, ${date}::date, 'WORK', ${activity}, ${vehicleId}, true)
      ON CONFLICT ("employeeId", "date") DO UPDATE SET "sourceActivity" = EXCLUDED."sourceActivity", "vehicleId" = EXCLUDED."vehicleId"
      WHERE "EmployeeDay"."reportedByEmployee" AND "EmployeeDay".status = 'WORK'
    `;
    if (!changed) return "Esa fecha ya tiene una jornada registrada por administración.";
    await recordAudit(tx, {
      actor, action: "UPDATE", entity: "EMPLOYEE", entityId: employee.id, entityLabel: employee.name,
      summary: `Jornada registrada por el empleado · ${date}`
    });
    return "Tu jornada quedó guardada.";
  });
  revalidatePath(EMPLOYEE_CALENDAR_PATH);
  revalidatePath(EMPLOYEE_REPORT_PATH);
  return done(notice);
}
