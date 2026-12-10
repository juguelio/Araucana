"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { EMPLOYEE_CALENDAR_PATH, EMPLOYEES_PATH, calendarHref, employeeDayLabels, employeeDayRange, employeeDayStatuses } from "@/lib/admin/employee-calendar";
import { recordAudit } from "@/lib/audit/record";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { fechaUTC } from "@/lib/school-runs/week";

export async function saveEmployee(id: string, form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const name = String(form.get("name") ?? "").trim();
  const userId = String(form.get("userId") ?? "") || null;
  const done = (notice: string, ficha = id) => redirect(`${EMPLOYEES_PATH}?${new URLSearchParams({ notice, ...(ficha ? { ficha } : {}) })}`);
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

export async function saveEmployeeDays(context: { date: string; employee: string }, form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const employeeId = String(form.get("employeeId") ?? "");
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") || from);
  const status = employeeDayStatuses.find((value) => value === form.get("status"));
  const note = String(form.get("note") ?? "").trim();
  const days = employeeDayRange(from, to);
  const done = (notice: string, date = context.date, focus = "") => {
    const selected = fechaUTC(date) ? date : "";
    redirect(calendarHref({
      notice,
      ...(selected ? { mes: selected.slice(0, 7), dia: selected } : {}),
      ...(context.employee ? { empleado: context.employee } : {}),
      ...(focus ? { editar: focus } : {})
    }, "#jornadas-del-dia"));
  };

  if (!employeeId || !days || !status || note.length > 300) {
    return done("Elegí un empleado, un estado y un rango de hasta 366 días.", context.date, employeeId);
  }
  const saved = await prisma.$transaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: employeeId }, select: { name: true } });
    if (!employee) return false;
    // UNSET conserva la decisión de quitar el registro ante una futura reimportación.
    const storedNote = status === "UNSET" ? null : note || null;
    const rows = days.map((date) =>
      Prisma.sql`(${employeeId}, ${date.toISOString().slice(0, 10)}::date, ${status}::"EmployeeDayStatus", ${storedNote})`);
    await tx.$executeRaw`
      INSERT INTO "EmployeeDay" ("employeeId", "date", "status", "note") VALUES ${Prisma.join(rows)}
      ON CONFLICT ("employeeId", "date") DO UPDATE SET "status" = EXCLUDED."status", "note" = EXCLUDED."note"
    `;
    await recordAudit(tx, {
      actor, action: "UPDATE", entity: "EMPLOYEE", entityId: employeeId, entityLabel: employee.name,
      summary: `Calendario laboral · ${from}${from === to ? "" : ` al ${to}`} · ${employeeDayLabels[status]}`
    });
    return true;
  });
  revalidatePath(EMPLOYEE_CALENDAR_PATH);
  return saved ? done(days.length === 1 ? "Jornada guardada." : `${days.length} jornadas guardadas.`, from)
    : done("No se encontró el empleado.");
}
