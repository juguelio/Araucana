"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { EMPLOYEE_CALENDAR_PATH, EMPLOYEE_REPORT_PATH, EMPLOYEES_PATH, calendarHref, employeeDayLabels, employeeDayRange, employeeDayStatuses } from "@/lib/admin/employee-calendar";
import { recordAudit } from "@/lib/audit/record";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { fechaUTC } from "@/lib/school-runs/week";

export async function saveEmployee(id: string, filters: { q?: string; rol?: string }, form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const name = String(form.get("name") ?? "").trim();
  const userId = String(form.get("userId") ?? "") || null;
  const done = (notice: string, ficha = id) => redirect(`${EMPLOYEES_PATH}?${new URLSearchParams({ ...filters, notice, ...(ficha ? { ficha } : {}) })}`);
  if (!name || name.length > 120) {
    done("Ingresá un nombre de hasta 120 caracteres.", id || "nueva");
  }
  try {
    await prisma.$transaction(async (tx) => {
      const data = { name, userId };
      const employee = id
        ? await tx.employee.update({ where: { id }, data })
        : await tx.employee.create({ data });
      await recordAudit(tx, {
        actor, action: id ? "UPDATE" : "CREATE", entity: "EMPLOYEE", entityId: employee.id,
        entityLabel: name, summary: id ? "Ficha de empleado actualizada" : "Ficha de empleado creada"
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") done("La cuenta elegida ya está vinculada a otro empleado.", id || "nueva");
      if (error.code === "P2003") done("La cuenta elegida ya no está disponible.", id || "nueva");
      if (error.code === "P2025") done("La ficha ya no está disponible.", "");
    }
    throw error;
  }
  revalidatePath(EMPLOYEES_PATH);
  revalidatePath(EMPLOYEE_CALENDAR_PATH);
  done(id ? "Ficha actualizada." : "Empleado registrado.", "");
}

export async function saveEmployeeDays(context: { date: string; employee: string; editing?: string }, form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const employeeId = String(form.get("employeeId") ?? "");
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") || from);
  const status = employeeDayStatuses.find((value) => value === form.get("status"));
  const note = String(form.get("note") ?? "").trim();
  const activity = String(form.get("activity") ?? "").trim();
  const vehicleId = status === "WORK" ? String(form.get("vehicleId") ?? "") || null : null;
  const days = employeeDayRange(from, to);
  const done = (notice: string, date = context.date, returnToEditor = false) => {
    const selected = fechaUTC(date) ? date : "";
    const editor: Record<string, string> = context.editing ? { editar: context.editing } : { crear: "1" };
    redirect(calendarHref({
      notice,
      ...(selected ? { mes: selected.slice(0, 7), dia: selected } : {}),
      ...(context.employee ? { empleado: context.employee } : {}),
      ...(returnToEditor ? editor : {})
    }));
  };

  if (!employeeId || !days || !status || note.length > 300 || activity.length > 500) {
    return done("Revisá el empleado, el estado, el rango de hasta 366 días y la longitud de los campos.", context.date, true);
  }
  const saved = await prisma.$transaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: employeeId }, select: { name: true } });
    if (!employee) return "missing";
    if (vehicleId && !await tx.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } })) return "vehicle";
    // UNSET conserva la decisión de quitar la jornada frente a una nueva carga del empleado.
    const storedNote = status === "UNSET" ? null : note || null;
    const storedActivity = status === "WORK" ? activity || null : null;
    const rows = days.map((date) =>
      Prisma.sql`(${employeeId}, ${date.toISOString().slice(0, 10)}::date, ${status}::"EmployeeDayStatus", ${storedNote}, ${storedActivity}, ${vehicleId})`);
    await tx.$executeRaw`
      INSERT INTO "EmployeeDay" ("employeeId", "date", "status", "note", "sourceActivity", "vehicleId") VALUES ${Prisma.join(rows)}
      ON CONFLICT ("employeeId", "date") DO UPDATE SET "status" = EXCLUDED."status", "note" = EXCLUDED."note",
        "sourceActivity" = EXCLUDED."sourceActivity", "vehicleId" = EXCLUDED."vehicleId", "reportedByEmployee" = false
    `;
    await recordAudit(tx, {
      actor, action: "UPDATE", entity: "EMPLOYEE", entityId: employeeId, entityLabel: employee.name,
      summary: `Calendario laboral · ${from}${from === to ? "" : ` al ${to}`} · ${employeeDayLabels[status]}`
    });
    return "saved";
  });
  if (saved === "missing") return done("No se encontró el empleado.");
  if (saved === "vehicle") return done("La nave elegida ya no está disponible.", context.date, true);
  revalidatePath(EMPLOYEE_CALENDAR_PATH);
  revalidatePath(EMPLOYEE_REPORT_PATH);
  return done(days.length === 1 ? "Jornada guardada." : `${days.length} jornadas guardadas.`, from);
}
