import type { EmployeeDayStatus } from "@prisma/client";
import { fechaUTC } from "@/lib/school-runs/week";

export const EMPLOYEES_PATH = "/admin/usuarios/personal";
export const EMPLOYEE_CALENDAR_PATH = "/admin/usuarios/calendario";
export const EMPLOYEE_REPORT_PATH = "/perfil/jornadas";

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
export const MAX_EMPLOYEE_DAY_RANGE = 366;
export const employeeWeekdays = [
  { value: "1", label: "Lunes", short: "Lun" },
  { value: "2", label: "Martes", short: "Mar" },
  { value: "3", label: "Miércoles", short: "Mié" },
  { value: "4", label: "Jueves", short: "Jue" },
  { value: "5", label: "Viernes", short: "Vie" },
  { value: "6", label: "Sábado", short: "Sáb" },
  { value: "0", label: "Domingo", short: "Dom" }
] as const;

export function calendarHref(params: Record<string, string>) {
  return `${EMPLOYEE_CALENDAR_PATH}?${new URLSearchParams(params)}`;
}

export function employeeDayRange(from: string, to: string, weekdays?: ReadonlySet<string>) {
  const start = fechaUTC(from);
  const end = fechaUTC(to);
  const dayMs = 86_400_000;
  if (!start || !end) return null;
  const count = (end.getTime() - start.getTime()) / dayMs + 1;
  if (count < 1 || count > MAX_EMPLOYEE_DAY_RANGE) return null;
  const dates = Array.from({ length: count }, (_, index) => new Date(start.getTime() + index * dayMs));
  return weekdays ? dates.filter(date => weekdays.has(String(date.getUTCDay()))) : dates;
}
