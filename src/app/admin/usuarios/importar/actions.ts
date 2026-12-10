"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { EMPLOYEE_CALENDAR_PATH, EMPLOYEES_PATH, calendarHref } from "@/lib/admin/employee-calendar";
import { employeeNameSignature, mergeWorkbookDay, readEmployeeWorkbook } from "@/lib/admin/employee-workbook";
import { getManagedUserRoleName } from "@/lib/admin/users";
import { recordAudit } from "@/lib/audit/record";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { fechaUTC } from "@/lib/school-runs/week";
import type { EmployeeImportState } from "./import-state";

const MAX_BYTES = 4 * 1024 * 1024;

export async function importEmployeeWorkbook(previous: EmployeeImportState, form: FormData): Promise<EmployeeImportState> {
  const actor = await getCurrentAdminOrRedirect();
  const file = form.get("file");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".xlsx") || !file.size || file.size > MAX_BYTES) {
    return { message: "Elegí un archivo .xlsx de hasta 4 MB." };
  }
  let workbook: Awaited<ReturnType<typeof readEmployeeWorkbook>>;
  try {
    workbook = await readEmployeeWorkbook(Buffer.from(await file.arrayBuffer()));
  } catch {
    return { message: "No se pudo leer el archivo. Revisá que sea un .xlsx válido con hasta 30.000 jornadas." };
  }
  const { people, periods, skipped, ambiguousNames } = workbook;
  if (!people.length) return { message: "No encontré jornadas para importar en las pestañas mensuales con columnas Fecha y Viaje, Trabajo o Actividad." };
  const nameKeys = people.map(({ key }) => key);
  const aliasQuery = { where: { nameKey: { in: nameKeys } } };

  if (form.get("operation") === "preview") {
    const [employees, aliases] = await Promise.all([
      prisma.employee.findMany({
        select: { id: true, name: true, user: { select: { email: true, role: true } } },
        orderBy: { name: "asc" }
      }),
      prisma.employeeImportName.findMany(aliasQuery)
    ]);
    const linkedNames = new Map(aliases.map(({ nameKey, employeeId }) => [nameKey, employeeId]));
    return {
      preview: {
        employees: employees.map(({ id, name, user }) => ({
          id, name, roleLabel: user ? getManagedUserRoleName(user.role) : "Cuenta pendiente", email: user?.email ?? null
        })),
        periods, skipped, ambiguousNames,
        people: people.map(({ key, name, days }) => {
          const linked = linkedNames.get(key);
          const signature = employeeNameSignature(name);
          const matches = signature.includes(" ") ? employees.filter((employee) => employeeNameSignature(employee.name) === signature) : [];
          return { key, name, count: days.length, match: linked ?? (matches.length === 1 ? matches[0].id : ""), linked: Boolean(linked) };
        }).sort((a, b) => a.name.localeCompare(b.name, "es-AR"))
      }
    };
  }

  if (form.get("operation") !== "import") return { message: "Volvé a revisar la planilla antes de importar." };
  const choices = people.map((person) => ({ ...person, choice: String(form.get(`employee:${person.key}`) ?? "") }));
  const selected = choices.filter(({ choice }) => choice && choice !== "skip");
  if (!selected.length) return { ...previous, message: "Elegí al menos un empleado para importar." };

  try {
    const result = await prisma.$transaction(async (tx) => {
      const aliases = await tx.employeeImportName.findMany(aliasQuery);
      const linkedNames = new Map(aliases.map(({ nameKey, employeeId }) => [nameKey, employeeId]));
      const ids = [...new Set(selected.map(({ choice }) => choice).filter((choice) => choice !== "new"))];
      const employees = await tx.employee.findMany({ where: { id: { in: ids } }, select: { id: true } });
      if (employees.length !== ids.length || selected.some(({ key, choice }) => linkedNames.has(key) && linkedNames.get(key) !== choice)) {
        return null;
      }

      type ImportedDay = (typeof people)[number]["days"][number];
      const rows = new Map<string, { employeeId: string; day: ImportedDay } | null>();
      let created = 0;
      for (const { key, name, days, choice } of selected) {
        const employeeId = choice === "new"
          ? (await tx.employee.create({ data: { name }, select: { id: true } })).id
          : choice;
        if (choice === "new") created++;
        if (!linkedNames.has(key)) await tx.employeeImportName.create({ data: { nameKey: key, employeeId } });
        for (const day of days) {
          const rowKey = `${employeeId}/${day.date}`;
          const seen = rows.get(rowKey);
          const merged = mergeWorkbookDay(seen === null ? null : seen?.day, day);
          rows.set(rowKey, merged ? { employeeId, day: merged } : null);
        }
      }
      const valid = [...rows.values()].flatMap((row) => row ? [{ ...row.day, employeeId: row.employeeId, date: fechaUTC(row.day.date)! }] : []);
      const { count } = await tx.employeeDay.createMany({ data: valid, skipDuplicates: true });
      const details = valid.filter((row) => row.sourceActivity || row.sourceVehicle);
      let supplemented = 0;
      for (let offset = 0; offset < details.length; offset += 1_000) {
        const batch = details.slice(offset, offset + 1_000).map(({ employeeId, date, sourceActivity, sourceVehicle }) =>
          Prisma.sql`(${employeeId}, ${date.toISOString().slice(0, 10)}::date, ${sourceActivity}::text, ${sourceVehicle}::text)`);
        // Una reimportación puede completar datos del Excel en una jornada de trabajo existente.
        // Las observaciones y los estados guardados en el CRM conservan su prioridad.
        supplemented += await tx.$executeRaw`
          UPDATE "EmployeeDay" AS jornada
          SET "sourceActivity" = COALESCE(jornada."sourceActivity", planilla.actividad),
              "sourceVehicle" = COALESCE(jornada."sourceVehicle", planilla.nave)
          FROM (VALUES ${Prisma.join(batch)}) AS planilla(empleado, fecha, actividad, nave)
          WHERE jornada."employeeId" = planilla.empleado AND jornada."date" = planilla.fecha AND jornada.status = 'WORK'
          AND ((jornada."sourceActivity" IS NULL AND planilla.actividad IS NOT NULL)
            OR (jornada."sourceVehicle" IS NULL AND planilla.nave IS NOT NULL))
        `;
      }
      const preserved = valid.length - count;
      const conflicts = rows.size - valid.length;
      await recordAudit(tx, {
        actor, action: "IMPORT", entity: "EMPLOYEE",
        summary: `${count} jornadas importadas, ${created} fichas creadas, ${preserved} jornadas existentes conservadas, ${supplemented} detalles completados`
      });
      return { count, created, preserved, conflicts, supplemented };
    }, { timeout: 25_000 });
    if (!result) return { ...previous, message: "Las fichas vinculadas cambiaron. Revisá el archivo de nuevo." };
    revalidatePath(EMPLOYEE_CALENDAR_PATH);
    revalidatePath(EMPLOYEES_PATH);
    const notice = [
      `Jornadas importadas: ${result.count}. Fichas nuevas: ${result.created}.`,
      result.preserved ? `Jornadas existentes conservadas: ${result.preserved}.` : "",
      result.supplemented ? `Jornadas con actividad o nave completadas: ${result.supplemented}.` : "",
      result.conflicts ? `Días con estados contradictorios omitidos: ${result.conflicts}.` : "",
      choices.length > selected.length ? `Nombres omitidos: ${choices.length - selected.length}.` : ""
    ].filter(Boolean).join(" ");
    redirect(calendarHref({ mes: periods.at(-1)!, notice }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2003", "P2034"].includes(error.code)) {
      return { ...previous, message: "Otra operación cambió las fichas. Revisá el archivo de nuevo." };
    }
    throw error;
  }
}
