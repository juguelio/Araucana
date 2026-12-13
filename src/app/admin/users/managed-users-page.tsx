import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { DriverSheetLabel } from "@/components/driver-sheet-label";
import { getManagedUserRoleName, type ManagedUserRole } from "@/lib/admin/users";
import { formatCurrency } from "@/lib/admin/salary";
import { canDeleteManagedUser, canSeeSalary, managedUsersBasePath } from "@/lib/admin/driver-access";
import { getCurrentAdminOrRedirect, getCurrentDriverManagerOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { driversWithServiceOrders } from "@/lib/driver/service-orders";
import { localDateKey } from "@/lib/operations/day-board";
import { EXPIRY_LABELS, LICENSE_SCOPES, expiryDaysLabel, expiryStatus, formatExpiryDay, todayInArgentina, worstStatus, type ExpiryStatus, type LicenseScope } from "@/lib/admin/driver-documents";
import { EncabezadoOrdenable, OrdenOculto } from "@/components/admin-list/encabezado-ordenable";
import { Paginador } from "@/components/admin-list/paginador";
import { hrefDePagina, leerOrden, leerPagina, ordenarEnMemoria, paginar, type OrdenDeListado } from "@/lib/admin/list-order";
import { EmployeesNavigation } from "../usuarios/employees-navigation";
import "./users.css";
import { deleteManagedUserAction, setManagedUserActiveAction } from "./actions";

type ManagedUsersPageProps = {
  role?: ManagedUserRole;
  notice?: string;
  query?: string;
  /**
   * `drivers` es la pantalla de choferes: la abre también la secretaría y muestra menos cosas
   * (sin sueldos y sin borrado). Sin el prop, es el CRM y sigue siendo sólo de administración.
   */
  access?: "admin" | "drivers";
  /** Ruta de este listado (`/admin/usuarios`, `/admin/choferes`, `/admin/secretarias`): los links de orden y página vuelven acá. */
  base: string;
  /** Parámetros de la URL: orden (`orden`, `dir`) y página (`page`), además de la búsqueda. */
  params?: Record<string, string | string[] | undefined>;
};

const POR_PAGINA = 25;

/**
 * Columnas ordenables (issue #192). `defecto` no tiene encabezado: es el orden de siempre (pendientes
 * e inactivas primero, después el alta más reciente). El listado se trae entero —son decenas de cuentas
 * y las tarjetas de arriba cuentan sobre todas— y se ordena y pagina en memoria: la licencia y los
 * antecedentes son vencimientos calculados.
 */
const COLUMNAS = ["nombre", "email", "rol", "dni", "licencia", "antecedentes", "sueldo", "alta", "estado", "defecto"] as const;
type Columna = (typeof COLUMNAS)[number];
const POR_DEFECTO: OrdenDeListado<Columna> = { columna: "defecto", direccion: "asc" };

export async function ManagedUsersPage({ role, notice, query = "", access = "admin", base, params = {} }: ManagedUsersPageProps) {
  const sessionUser = access === "drivers" ? await getCurrentDriverManagerOrRedirect() : await getCurrentAdminOrRedirect();
  const search = query.trim();
  const users = await prisma.user.findMany({
    where: {
      ...(role ? { role } : {}),
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }] } : {})
    },
    orderBy: [{ isActive: "asc" }, { createdAt: "desc" }],
    select: {
      id: true, email: true, name: true, role: true, isActive: true, monthlySalaryCents: true, salaryCurrency: true, createdAt: true,
      driverProfile: { select: { documentNumber: true, licenseCategory: true, licenseScope: true, licenseExpiresAt: true, criminalRecordExpiresAt: true } }
    }
  });
  const pendingCount = users.filter((user) => !user.isActive && user.role === "USER").length;
  const activeCount = users.filter((user) => user.isActive).length;

  const verSueldo = canSeeSalary(sessionUser.role);
  const puedeBorrar = canDeleteManagedUser(sessionUser.role);
  const esChoferes = access === "drivers";
  const basePath = esChoferes ? "/admin/choferes" : managedUsersBasePath(sessionUser.role);
  // La documentación (DNI, licencia y antecedentes) se ve en el listado de choferes.
  const verDocumentacion = esChoferes || role === "DRIVER";
  const hoy = todayInArgentina();
  const documentacion = (user: (typeof users)[number]) => {
    const licencia = expiryStatus(user.driverProfile?.licenseExpiresAt, hoy);
    const antecedentes = expiryStatus(user.driverProfile?.criminalRecordExpiresAt, hoy);
    const diasLicencia = expiryDaysLabel(user.driverProfile?.licenseExpiresAt, hoy);
    const diasAntecedentes = expiryDaysLabel(user.driverProfile?.criminalRecordExpiresAt, hoy);
    return { licencia, antecedentes, diasLicencia, diasAntecedentes, peor: worstStatus([licencia, antecedentes]) };
  };
  const aRevisar = verDocumentacion ? users.filter((user) => user.isActive && documentacion(user).peor !== "VALID").length : 0;
  const columnas = 6 + (verSueldo ? 1 : 0) + (verDocumentacion ? 3 : 0);
  const texto = (clave: string) => (typeof params[clave] === "string" ? (params[clave] as string) : undefined);
  // Sólo se ordena por lo que esta pantalla muestra: la secretaría no ve sueldos en choferes, así que
  // `?orden=sueldo` no puede ordenarle la lista por sueldo.
  const visibles = COLUMNAS.filter((columna) =>
    (columna !== "sueldo" || verSueldo) &&
    (columna !== "rol" || !esChoferes) &&
    (!["dni", "licencia", "antecedentes"].includes(columna) || verDocumentacion));
  const orden = leerOrden(visibles, POR_DEFECTO, { orden: texto("orden"), dir: texto("dir") });
  const ordenadas = ordenarEnMemoria(users, orden, {
    nombre: (user) => user.name,
    email: (user) => user.email,
    rol: (user) => getManagedUserRoleName(user.role as ManagedUserRole),
    dni: (user) => user.driverProfile?.documentNumber,
    licencia: (user) => user.driverProfile?.licenseExpiresAt,
    antecedentes: (user) => user.driverProfile?.criminalRecordExpiresAt,
    sueldo: (user) => (user.role === "SECRETARY" || user.role === "DRIVER" ? user.monthlySalaryCents : null),
    alta: (user) => user.createdAt,
    estado: (user) => (user.isActive ? "Activo" : user.role === "USER" ? "Pendiente" : "Inactivo"),
    defecto: () => 0
  });
  const pagina = paginar(ordenadas, leerPagina(params.page), POR_PAGINA);
  const conHojaDeHoy = esChoferes
    ? await driversWithServiceOrders(pagina.items.map(({ id }) => id), localDateKey(new Date()))
    : null;
  const encabezado = (etiqueta: string, columna: Columna) => (
    <EncabezadoOrdenable etiqueta={etiqueta} columna={columna} orden={orden} base={base} params={params} />
  );

  return (
    <AdminShell role={sessionUser.role}
      title={esChoferes ? "Choferes" : role ? getManagedUserRoleName(role) : "CRM · Empleados"}
      eyebrow="Panel de administración"
      notice={notice}
      action={<Link className="button" href={`${basePath}/nuevo`}>{esChoferes ? "Crear chofer" : "Crear usuario"}</Link>}
    >
      {!role && !esChoferes && <EmployeesNavigation current="accounts" role={sessionUser.role} />}
      <section className="admin-grid">
        <div className="admin-card"><span className="muted">{esChoferes ? "Inactivos" : "Pendientes"}</span><strong>{esChoferes ? users.length - activeCount : pendingCount}</strong></div>
        <div className="admin-card"><span className="muted">Activos</span><strong>{activeCount}</strong></div>
        <div className="admin-card"><span className="muted">Total</span><strong>{users.length}</strong></div>
        {verDocumentacion && (
          <div className="admin-card"><span className="muted">Documentación a revisar</span><strong>{aRevisar}</strong></div>
        )}
      </section>

      <form method="get" action={base} className="admin-form-grid" style={{ margin: "1.5rem 0" }}>
        <OrdenOculto orden={orden} />
        <label>
          Buscar por nombre o email
          <input type="search" name="q" defaultValue={search} placeholder="Nombre o correo" />
        </label>
        <div className="form-actions"><button className="button" type="submit">Buscar</button></div>
      </form>

      <p className="muted">
        {esChoferes
          ? "Los choferes son cuentas con acceso a su planilla del día. Un chofer inactivo no aparece para asignar en «Salidas del día»."
          : "Gestioná desde acá todas las cuentas, sus roles y permisos. Las cuentas pendientes necesitan aprobación antes de acceder."}
      </p>
      <table className="data-table">
        <thead>
          <tr>
            {encabezado("Nombre", "nombre")}{encabezado("Email", "email")}{!esChoferes && encabezado("Rol", "rol")}
            {verDocumentacion && <>{encabezado("DNI", "dni")}{encabezado("Licencia", "licencia")}{encabezado("Antecedentes", "antecedentes")}</>}
            {verSueldo && encabezado("Sueldo", "sueldo")}
            {encabezado("Alta", "alta")}{encabezado("Estado", "estado")}<th>Acciones</th>
          </tr>
        </thead>
        <tbody><FilasContinuas pagina={pagina.page}>
          {pagina.items.map((user) => (
            <tr key={user.id}>
              <td>{esChoferes
                ? <Link className="driver-name-link" href={`/admin/choferes/${user.id}/actividad`}>{user.name || user.email}</Link>
                : user.name ?? "-"}</td>
              <td>{user.email}</td>
              {!esChoferes && <td>{getManagedUserRoleName(user.role as ManagedUserRole)}</td>}
              {verDocumentacion && (
                <>
                  <td>{user.driverProfile?.documentNumber ?? <ExpiryPill status="MISSING" />}</td>
                  <td>
                    {user.driverProfile ? (
                      <span className="driver-doc">
                        {user.driverProfile.licenseCategory} · {LICENSE_SCOPES[user.driverProfile.licenseScope as LicenseScope] ?? user.driverProfile.licenseScope}
                        <small>vence {formatExpiryDay(user.driverProfile.licenseExpiresAt)}{documentacion(user).diasLicencia ? ` · ${documentacion(user).diasLicencia}` : ""}</small>
                      </span>
                    ) : null}
                    <ExpiryPill status={documentacion(user).licencia} />
                  </td>
                  <td>
                    {user.driverProfile ? <span className="driver-doc"><small>vence {formatExpiryDay(user.driverProfile.criminalRecordExpiresAt)}{documentacion(user).diasAntecedentes ? ` · ${documentacion(user).diasAntecedentes}` : ""}</small></span> : null}
                    <ExpiryPill status={documentacion(user).antecedentes} />
                  </td>
                </>
              )}
              {verSueldo && <td>{user.role === "SECRETARY" || user.role === "DRIVER" ? formatCurrency(user.monthlySalaryCents, user.salaryCurrency) : "-"}</td>}
              <td>{user.createdAt.toLocaleDateString("es-AR")}</td>
              <td><span className={`status-pill ${user.isActive ? "active" : "inactive"}`}>{user.isActive ? "Activo" : user.role === "USER" ? "Pendiente" : "Inactivo"}</span></td>
              <td>
                <div className="table-actions">
                  {conHojaDeHoy?.has(user.id) && (
                    <Link className="ghost-button" href={`/admin/choferes/${user.id}/ordenes`} prefetch={false}>
                      <DriverSheetLabel />
                    </Link>
                  )}
                  <Link className="ghost-button" href={`${user.role === "DRIVER" ? "/admin/choferes" : basePath}/${user.id}`}>Editar</Link>
                  {user.role !== "DRIVER" && (
                    <form action={setManagedUserActiveAction}>
                      <input type="hidden" name="id" value={user.id} />
                      <input type="hidden" name="isActive" value={user.isActive ? "false" : "true"} />
                      <button className="ghost-button" type="submit">{user.isActive ? "Desactivar" : "Activar"}</button>
                    </form>
                  )}
                  {puedeBorrar && user.role !== "DRIVER" && (
                    <form action={deleteManagedUserAction}>
                      <input type="hidden" name="id" value={user.id} />
                      <button className="danger-button" type="submit">Eliminar</button>
                    </form>
                  )}
                </div>
              </td>
            </tr>
          ))}
          {users.length === 0 ? <tr><td colSpan={columnas}>{esChoferes ? "Todavía no hay choferes cargados." : "No hay cuentas que coincidan con la búsqueda."}</td></tr> : null}
        </FilasContinuas></tbody>
      </table>
      <Paginador {...pagina} hrefPagina={(n) => hrefDePagina(base, params, n)} etiqueta="cuentas" />
    </AdminShell>
  );
}

/** Vigente en verde; por vencer, vencido o faltante, marcado para revisar. */
function ExpiryPill({ status }: { status: ExpiryStatus }) {
  return <span className={`status-pill ${status === "VALID" ? "active" : "inactive"}`} data-vencimiento={status}>{EXPIRY_LABELS[status]}</span>;
}
