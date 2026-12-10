import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { EMPLOYEE_CALENDAR_PATH } from "@/lib/admin/employee-calendar";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { EmployeesNavigation } from "../employees-navigation";
import { EmployeeImportForm } from "./import-form";

export default async function EmployeeImportPage() {
  const actor = await getCurrentAdminOrRedirect();
  return <AdminShell role={actor.role} eyebrow="CRM · Empleados" title="Importar jornadas"
    action={<Link className="ghost-button" href={EMPLOYEE_CALENDAR_PATH}>Volver al calendario</Link>}>
    <EmployeesNavigation role={actor.role} current="calendar" />
    <p>Descargá la planilla de días trabajados desde Google Sheets en formato Excel (.xlsx) y elegí el archivo para revisarlo.</p>
    <EmployeeImportForm />
  </AdminShell>;
}
