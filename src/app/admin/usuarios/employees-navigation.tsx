import Link from "next/link";
import { CrmNavigation } from "../crm-navigation";
import { EMPLOYEE_CALENDAR_PATH, EMPLOYEES_PATH } from "@/lib/admin/employee-calendar";
import type { AppRole } from "@/lib/auth/roles";
import "./employees.css";

const sections = [
  { id: "calendar", label: "Calendario laboral", href: EMPLOYEE_CALENDAR_PATH },
  { id: "employees", label: "Personal", href: EMPLOYEES_PATH },
  { id: "accounts", label: "Cuentas y permisos", href: "/admin/usuarios" }
] as const;

export function EmployeesNavigation({ current, role }: { current: typeof sections[number]["id"]; role: AppRole }) {
  return <>
    <CrmNavigation current="usuarios" role={role} />
    <nav className="employees-tabs" aria-label="Empleados">
      {sections.map(({ id, label, href }) => (
        <Link key={id} href={href} aria-current={id === current ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  </>;
}
