import type { EmployeeDayStatus } from "@prisma/client";
import { fechaUTC } from "@/lib/school-runs/week";

export const EMPLOYEES_PATH = "/admin/usuarios/personal";
export const EMPLOYEE_CALENDAR_PATH = "/admin/usuarios/calendario";
export const EMPLOYEE_IMPORT_PATH = "/admin/usuarios/importar";

export const employeeDayLabels: Record<EmployeeDayStatus, string> = {
  WORK: "Trabajo",
  OFF: "Franco",
  HOLIDAY: "Feriado",
  VACATION: "Vacaciones",
  LEAVE: "Licencia",
  ABSENT: "Ausencia",
  UNSET: "Sin registro"
};

export const employeeDayStatuses = Object.keys(employeeDayLabels) as EmployeeDayStatus[];

export function calendarHref(params: Record<string, string>, anchor = "") {
  return `${EMPLOYEE_CALENDAR_PATH}?${new URLSearchParams(params)}${anchor}`;
}

export function employeeDayRange(from: string, to: string) {
  const start = fechaUTC(from);
  const end = fechaUTC(to);
  const dayMs = 86_400_000;
  if (!start || !end) return null;
  const count = (end.getTime() - start.getTime()) / dayMs + 1;
  return count >= 1 && count <= 366
    ? Array.from({ length: count }, (_, index) => new Date(start.getTime() + index * dayMs))
    : null;
}
