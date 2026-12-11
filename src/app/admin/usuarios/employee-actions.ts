"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { EMPLOYEE_CALENDAR_PATH, EMPLOYEE_REPORT_PATH, EMPLOYEES_PATH, MAX_EMPLOYEE_DAY_RANGE, calendarHref, employeeDayLabels, employeeDayRange, employeeDayStatuses } from "@/lib/admin/employee-calendar";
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
  const end = String(form.get("to") ?? "");
  const to = end || from;
  const status = employeeDayStatuses.find((value) => value === form.get("status"));
  const note = String(form.get("note") ?? "").trim();
  const activity = String(form.get("activity") ?? "").trim();
  const vehicleId = status === "WORK" ? String(form.get("vehicleId") ?? "") || null : null;
  const selection = new Set(form.getAll("weekday").map(String));
  const repeating = !context.editing && (from !== to || selection.size > 0);
  const days = employeeDayRange(from, to, repeating ? selection : undefined);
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

  if (repeating && !end) return done("Elegí hasta qué fecha se repite el horario.", context.date, true);
  if (!employeeId || !days || !status || note.length > 300 || activity.length > 500) {
    return done(`Revisá el empleado, el estado, el rango de hasta ${MAX_EMPLOYEE_DAY_RANGE} días y la longitud de los campos.`, context.date, true);
  }
  if (!days.length) return done(selection.size ? "Los días elegidos no coinciden con el rango de fechas." : "Elegí al menos un día de la semana.", context.date, true);
  const saved = await prisma.$transaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: employeeId }, select: { name: true } });
    if (!employee) return "missing";
    if (vehicleId && !await tx.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true } })) return "vehicle";
    // UNSET conserva la decisión de quitar la jornada frente a una nueva carga del empleado.
    const rows = days.map(date => ({ employeeId, date, status, vehicleId,
      note: status === "UNSET" ? null : note || null, activity: status === "WORK" ? activity || null : null }));
    const count = repeating ? (await tx.employeeDay.createMany({ data: rows, skipDuplicates: true })).count : await tx.$executeRaw`
      INSERT INTO "EmployeeDay" ("employeeId", "date", "status", "note", "sourceActivity", "vehicleId") VALUES ${Prisma.join(rows.map(row =>
        Prisma.sql`(${row.employeeId}, ${row.date.toISOString().slice(0, 10)}::date, ${row.status}::"EmployeeDayStatus", ${row.note}, ${row.activity}, ${row.vehicleId})`))}
      ON CONFLICT ("employeeId", "date") DO UPDATE SET "status" = EXCLUDED."status", "note" = EXCLUDED."note",
        "sourceActivity" = EXCLUDED."sourceActivity", "vehicleId" = EXCLUDED."vehicleId", "reportedByEmployee" = false
    `;
    if (count > 0) await recordAudit(tx, {
      actor, action: "UPDATE", entity: "EMPLOYEE", entityId: employeeId, entityLabel: employee.name,
      summary: `Calendario laboral · ${from}${from === to ? "" : ` al ${to}`} · ${employeeDayLabels[status]}${repeating ? ` · ${count} jornadas agregadas` : ""}`
    });
    return count;
  });
  if (saved === "missing") return done("No se encontró el empleado.", context.date, true);
  if (saved === "vehicle") return done("La nave elegida ya no está disponible.", context.date, true);
  revalidatePath(EMPLOYEE_CALENDAR_PATH);
  revalidatePath(EMPLOYEE_REPORT_PATH);
  const firstDate = days[0].toISOString().slice(0, 10);
  if (!saved) return done("Se conservaron los registros existentes en las fechas seleccionadas.", firstDate);
  const skipped = days.length - saved;
  const notice = saved === 1 ? "Jornada guardada." : `${saved} jornadas guardadas.`;
  const kept = skipped === 1 ? " Se conservó 1 registro existente." : skipped > 1 ? ` Se conservaron ${skipped} registros existentes.` : "";
  return done(notice + kept, firstDate);
}
