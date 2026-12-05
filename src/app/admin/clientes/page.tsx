import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import { clientFiscalText, clientesSoloEnViajes, getClient, listClients } from "@/lib/clients/referral-clients";
import { CrmNavigation } from "../crm-navigation";
import { ClientForm } from "./client-form";
import { PlataDeViajes } from "./corporativos/plata-de-viajes";
import { ViajesDelCliente } from "./corporativos/viajes-del-cliente";
import { leerAnio } from "./corporativos/datos";
import { CopyFiscalButton } from "./copy-fiscal-button";

export const dynamic = "force-dynamic";

type Params = Promise<{ q?: string | string[]; cliente?: string | string[]; nuevo?: string | string[]; nombre?: string | string[]; guardado?: string | string[]; anio?: string | string[] }>;

function text(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function AdminClientsPage({ searchParams }: { searchParams: Params }) {
  const session = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const query = text(params.q).slice(0, 120);
  const editName = text(params.cliente);
  const anio = leerAnio(text(params.anio) || undefined);
  const creating = text(params.nuevo) === "1";
  const [clients, editing] = await Promise.all([
    listClients(prisma, query),
    editName ? getClient(prisma, editName) : Promise.resolve(null)
  ]);
  // Los que existen en Viajes especiales pero no tienen ficha: sin esto la lista parecía vacía y no
  // había forma de llegar al cliente para cargarle una reserva (5-dic).
  const soloEnViajes = await clientesSoloEnViajes(prisma, clients.map((c) => c.name), query);
  const missing = editName && !editing;
  // Un cliente de viajes especiales puede no tener ficha todavía: se muestra igual, con sus viajes y
  // el botón para crear la ficha. Antes caía en «no encontramos» y no se veía nada (5-dic).
  const abierto = editName || editing?.name || "";
  const verPlata = isAdminRole(session.role);
  const notice = text(params.guardado) === "1" ? "Corporativo guardado." : undefined;

  return (
    <AdminShell
      role={session.role}
      title="CRM · Corporativos"
      eyebrow="Panel de administración"
      notice={notice}
      action={
        <>
          {verPlata ? (
            <Link className="ghost-button" href="/admin/contabilidad?seccion=viajes" prefetch={false}>
              Viajes especiales por cliente
            </Link>
          ) : null}
          <Link className="button" href="/admin/clientes?nuevo=1" prefetch={false}>Nuevo corporativo</Link>
        </>
      }
    >
      <CrmNavigation current="clientes" role={session.role} />
      {/* Con un cliente abierto se ve la ficha, no la lista: antes el link de Contabilidad dejaba la
          tabla de fichas arriba y parecía que no había pasado nada (5-dic). */}
      {abierto ? (
        <nav className="crm-volver" aria-label="Volver">
          <Link className="ghost-button" href={anio ? `/admin/clientes?anio=${anio}` : "/admin/clientes"} prefetch={false}>
            ‹ Todos los corporativos
          </Link>
          <h2 className="crm-ficha-titulo">{abierto}</h2>
        </nav>
      ) : (
      <>
      <p className="muted">
        Agencias, empresas, gremios y organismos que piden servicios. Guardá acá sus datos fiscales
        para no volver a buscarlos cuando piden factura.
      </p>

      <form method="get" action="/admin/clientes" className="admin-form-grid crm-search">
        <label>
          Buscar corporativos
          <input
            type="search"
            name="q"
            defaultValue={query}
            maxLength={120}
            placeholder="Nombre, razón social, CUIT, email o contacto"
          />
        </label>
        <div className="form-actions">
          <button className="button" type="submit">Buscar</button>
          {query ? <Link className="ghost-button" href="/admin/clientes">Limpiar búsqueda</Link> : null}
        </div>
      </form>

      <p role="status">
        {clients.length === 1 ? "1 cliente con ficha" : `${clients.length} clientes con ficha`}
        {soloEnViajes.length ? ` · ${soloEnViajes.length} ${soloEnViajes.length === 1 ? "cliente" : "clientes"} sólo en viajes especiales` : ""}
      </p>
      <div className="table-scroll">
        <table className="data-table" aria-label="Corporativos con datos fiscales">
          <thead>
            <tr>
              <th>Cliente</th>
              <th>CUIT</th>
              <th>Condición fiscal</th>
              <th>Contacto</th>
              <th>Reservas</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((client) => (
              <tr key={client.name}>
                <th scope="row">
                  {client.name}
                  {client.legalName ? <small className="muted">{client.legalName}</small> : null}
                </th>
                <td>{client.cuit || "—"}</td>
                <td>{client.taxCondition || "—"}</td>
                <td>
                  {client.contactName || client.email || client.phone ? (
                    <>
                      {client.contactName ? <strong>{client.contactName}</strong> : null}
                      {client.email ? <span>{client.email}</span> : null}
                      {client.phone ? <span>{client.phone}</span> : null}
                    </>
                  ) : "—"}
                </td>
                <td>{client.reservations}</td>
                <td>
                  <div className="form-actions">
                    <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(client.name)}`} prefetch={false}>
                      Editar
                    </Link>
                    <CopyFiscalButton text={clientFiscalText(client)} />
                  </div>
                </td>
              </tr>
            ))}
            {clients.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  {query ? "No hay clientes que coincidan con la búsqueda." : "Todavía no hay clientes cargados."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>


      {soloEnViajes.length ? (
        <section className="plain-card admin-section cc-seccion" aria-labelledby="cli-sin-ficha">
          <header>
            <h2 id="cli-sin-ficha">Sólo en viajes especiales · {soloEnViajes.length}</h2>
            <p className="muted">
              Ya son clientes: figuran en viajes especiales pero les falta la ficha con los datos fiscales.
              Entrá para ver sus viajes y cargarles una reserva; la ficha se puede crear desde ahí.
            </p>
          </header>
          <div className="table-scroll">
            <table className="data-table" aria-label="Clientes sólo en viajes especiales">
              <thead>
                <tr><th>Cliente</th><th>Viajes</th><th>Último viaje</th><th>Acciones</th></tr>
              </thead>
              <tbody>
                {soloEnViajes.map((c) => (
                  <tr key={c.nombre}>
                    <th scope="row">
                      <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(c.nombre)}${anio ? `&anio=${anio}` : ""}`} prefetch={false}>
                        {c.nombre}
                      </Link>
                      <small className="muted">sin ficha</small>
                    </th>
                    <td>{c.viajes}</td>
                    <td>{c.ultimo ? c.ultimo.toISOString().slice(0, 10).split("-").reverse().join("/") : "—"}</td>
                    <td>
                      <div className="form-actions">
                        <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(c.nombre)}&nuevo=1${anio ? `&anio=${anio}` : ""}`} prefetch={false}>
                          Crear ficha
                        </Link>
                        <Link className="table-link" href={`/admin/viajes-especiales/nuevo?cliente=${encodeURIComponent(c.nombre)}`} prefetch={false}>
                          Nuevo viaje especial
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      </>
      )}

      {/* El alta o la edición de los datos fiscales: aparece en la lista y también en la ficha sola. */}
      {creating || editing || missing ? <ClientForm client={editing} nombreSugerido={creating ? text(params.nombre)?.slice(0, 120) : missing ? abierto : undefined} /> : null}

      {abierto ? (
        <section className="plain-card admin-section cc-seccion" aria-label="Reserva para este cliente">
          <header>
            <h2>Reserva para {abierto}</h2>
            <p className="muted">
              {missing ? "Todavía no tiene ficha con datos fiscales. Podés cargar la reserva igual y crear la ficha después." : "Cargá una reserva y queda «derivada por» este cliente."}
            </p>
          </header>
          <p className="form-actions">
            <Link className="button" href={`/admin/reservas/nueva?agencia=${encodeURIComponent(abierto)}`} prefetch={false}>
              Cargar reserva
            </Link>
            <Link className="ghost-button" href={`/admin/viajes-especiales/nuevo?cliente=${encodeURIComponent(abierto)}`} prefetch={false}>
              Nuevo viaje especial
            </Link>
          </p>
        </section>
      ) : null}

      {/* Los viajes se ven siempre; los números de la empresa, sólo con permiso de administración. */}
      {abierto ? <ViajesDelCliente nombre={abierto} verPlata={verPlata} anio={anio} /> : null}
      {abierto && verPlata ? <PlataDeViajes nombre={abierto} anio={anio} /> : null}
    </AdminShell>
  );
}
