import Link from "next/link";
import { isAdminRole, type AppRole } from "@/lib/auth/roles";
import "./crm.css";

const sections = [
  { id: "usuarios", href: "/admin/usuarios/calendario", label: "Empleados" },
  { id: "pasajeros", href: "/admin/pasajeros", label: "Pasajeros" },
  // Los clientes son empresas, agencias y organismos: la sección se llama por lo que es (5-dic).
  { id: "clientes", href: "/admin/clientes", label: "Agencias" }
] as const;

export function CrmNavigation({ current, role }: { current: typeof sections[number]["id"]; role: AppRole }) {
  const visible = sections.filter(({ id }) => isAdminRole(role) || (role === "SECRETARY" && id === "clientes"));
  return (
    <nav className="crm-tabs" aria-label="Secciones del CRM">
      {visible.map(({ id, href, label }) => (
        <Link key={id} className={id === current ? "button" : "ghost-button"} href={href} aria-current={id === current ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
