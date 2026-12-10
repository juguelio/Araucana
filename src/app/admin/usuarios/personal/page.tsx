import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { EMPLOYEES_PATH, calendarHref } from "@/lib/admin/employee-calendar";
import { getManagedUserPath, getManagedUserRoleName, isManagedUserRole, managedUserRoles } from "@/lib/admin/users";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { AdminSubmitButton, AdminToast } from "../../form-ui";
import { saveEmployee } from "../employee-actions";
import { EmployeeDialog } from "../employee-dialog";
import { EmployeesNavigation } from "../employees-navigation";

export default async function EmployeeRosterPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const query = (key: string) => typeof params[key] === "string" ? params[key] : undefined;
  const profile = query("ficha");
  const search = query("q")?.trim() ?? "";
  const requestedRole = query("rol") ?? "";
  const role = requestedRole === "sin-cuenta" || isManagedUserRole(requestedRole) ? requestedRole : "";
  const employee = profile && profile !== "nueva" ? await prisma.employee.findUnique({ where: { id: profile } }) : null;
  const showForm = Boolean(employee || profile === "nueva");
  const [people, accounts] = await Promise.all([
    prisma.employee.findMany({
      where: {
        ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { user: { email: { contains: search, mode: "insensitive" } } }] } : {}),
        ...(role ? { user: role === "sin-cuenta" ? null : { role } } : {})
      },
      select: { id: true, name: true, user: { select: { id: true, email: true, role: true } } }
    }),
    showForm ? prisma.user.findMany({
      where: { OR: [{ employee: null }, ...(employee?.userId ? [{ id: employee.userId }] : [])] },
      select: { id: true, name: true, email: true, role: true },
      orderBy: [{ name: "asc" }, { email: "asc" }]
    }) : []
  ]);
  const searchFilter: Record<string, string> = { ...(search ? { q: search } : {}), ...(role ? { rol: role } : {}) };
  const profileLink = (id: string) => `${EMPLOYEES_PATH}?${new URLSearchParams({ ...searchFilter, ficha: id })}`;
  const closeHref = search || role ? `${EMPLOYEES_PATH}?${new URLSearchParams(searchFilter)}` : EMPLOYEES_PATH;

  return (
    <AdminShell role={actor.role} eyebrow="CRM" title="Empleados" notice={showForm ? undefined : query("notice")}
      action={<Link className="button" href={profileLink("nueva")} scroll={false} aria-haspopup="dialog">Nuevo empleado</Link>}>
      <EmployeesNavigation role={actor.role} current="employees" />

      <form method="get" action={EMPLOYEES_PATH} className="admin-form-grid employees-filter employee-roster-filter">
        <label>Nombre o correo<input name="q" type="search" defaultValue={search} /></label>
        <label>Rol en la app
          <select name="rol" defaultValue={role}>
            <option value="">Todos los roles</option>
            {managedUserRoles.map((option) => <option key={option} value={option}>{getManagedUserRoleName(option)}</option>)}
            <option value="sin-cuenta">Sin cuenta vinculada</option>
          </select>
        </label>
        <div className="form-actions"><button className="button" type="submit">Buscar</button></div>
      </form>
      <div className="employee-table">
        <table className="data-table">
          <thead><tr><th>Empleado</th><th>Rol en la app</th><th>Cuenta de la app</th><th>Acciones</th></tr></thead>
          <tbody>
            {people.sort((a, b) => a.name.localeCompare(b.name, "es-AR")).map(({ id, name, user }) => (
              <tr key={id}>
                <td><strong>{name}</strong></td>
                <td>{user ? getManagedUserRoleName(user.role) : "—"}</td>
                <td>{user ? <Link href={getManagedUserPath(undefined, `/${user.id}`)}>{user.email}</Link> : "Cuenta pendiente"}</td>
                <td><div className="table-actions">
                  <Link className="ghost-button" href={calendarHref({ empleado: id })}>Calendario</Link>
                  <Link className="ghost-button" href={profileLink(id)} scroll={false} prefetch={false}
                    aria-label={`Editar ficha de ${name}`} aria-haspopup="dialog">Editar ficha</Link>
                </div></td>
              </tr>
            ))}
            {!people.length && <tr><td colSpan={4}>{search || role ? "No hay empleados que coincidan con la búsqueda." : "Todavía no hay empleados registrados."}</td></tr>}
          </tbody>
        </table>
      </div>
      {showForm && <EmployeeDialog key={employee?.id ?? "nueva"} title={employee ? "Editar ficha" : "Registrar empleado"} eyebrow="Personal" closeHref={closeHref}>
        <form className="admin-form-grid employee-modal-form" action={saveEmployee.bind(null, employee?.id ?? "", searchFilter)}>
          <AdminToast message={query("notice")} />
          <label className="span-2">Nombre y apellido<input name="name" required maxLength={120} defaultValue={employee?.name ?? ""} /></label>
          <label className="span-2">Cuenta de la app (opcional)
            <select name="userId" defaultValue={employee?.userId ?? ""}>
              <option value="">Sin cuenta vinculada</option>
              {accounts.map(({ id, name, email, role }) =>
                <option key={id} value={id}>{name ? `${name} · ` : ""}{email} · {getManagedUserRoleName(role)}</option>)}
            </select>
          </label>
          <div className="form-actions span-2">
            <AdminSubmitButton>Guardar empleado</AdminSubmitButton>
            <Link href={closeHref} className="ghost-button" replace scroll={false}>Cancelar</Link>
          </div>
        </form>
      </EmployeeDialog>}
    </AdminShell>
  );
}
