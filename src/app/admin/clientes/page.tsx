import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import { clientFiscalText, clientesSoloEnViajes, getClient, listClients } from "@/lib/clients/referral-clients";
import { CrmNavigation } from "../crm-navigation";
import { AgencyAccount, BalanceSummary, listAgencyBalances } from "./agency-account";
import { ClientForm } from "./client-form";
import "./corporativos/corporativos.css";
import { ViajesDelCliente } from "./corporativos/viajes-del-cliente";
import { leerAnio } from "./corporativos/datos";
import { CopyFiscalButton } from "./copy-fiscal-button";

export const dynamic = "force-dynamic";

type Params = Promise<{ month?: string | string[]; q?: string | string[]; cliente?: string | string[]; nuevo?: string | string[]; nombre?: string | string[]; guardado?: string | string[]; anio?: string | string[] }>;

function text(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function AdminClientsPage({ searchParams }: { searchParams: Params }) {
  const session = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const query = text(params.q).slice(0, 120);
  const editName = text(params.cliente);
  const anio = leerAnio(text(params.anio) || undefined);
  const mesDeCuenta = text(params.month);
  const periodoDeCuenta: Record<string, string> = /^\d{4}-(0[1-9]|1[0-2])$/.test(mesDeCuenta) ? { month: mesDeCuenta } : { anio: String(anio) };
  const creating = text(params.nuevo) === "1";
  const [clients, editing] = await Promise.all([
    editName || creating ? Promise.resolve([]) : listClients(prisma, query),
    editName ? getClient(prisma, editName) : Promise.resolve(null)
  ]);
  // Los que existen en Viajes especiales pero no tienen ficha: sin esto la lista parecía vacía y no
  // había forma de llegar al cliente para cargarle una reserva (5-dic).
  const verPlata = isAdminRole(session.role);
  const names = clients.map(c => c.name);
  const [soloEnViajes, balances] = await Promise.all([
    editName || creating ? [] : clientesSoloEnViajes(prisma, names, query),
    verPlata && names.length ? listAgencyBalances(names) : undefined
  ]);
  const missing = editName && !editing;
  // Un cliente de viajes especiales puede no tener ficha todavía: se muestra igual, con sus viajes y
  // el botón para crear la ficha. Antes caía en «no encontramos» y no se veía nada (5-dic).
  const abierto = editing?.name || editName;
  const notice = text(params.guardado) === "1" ? "Agencia guardada." : undefined;

  return (
    <AdminShell
      role={session.role}
      title="CRM · Agencias"
      eyebrow="Panel de administración"
      notice={notice}
      action={
        <>
          {verPlata ? (
            <Link className="ghost-button" href={abierto ? `/admin/contabilidad?${new URLSearchParams({ seccion: "viajes", cliente: abierto, ...periodoDeCuenta })}` : "/admin/contabilidad?seccion=viajes"} prefetch={false}>
              {abierto ? "Ver contabilidad de viajes especiales" : "Contabilidad de viajes especiales"}
            </Link>
          ) : null}
          {verPlata && <Link className="ghost-button" href="/admin/clientes/historial">Historial de liquidaciones</Link>}
          <Link className="button" href="/admin/clientes?nuevo=1" prefetch={false}>Nueva agencia</Link>
        </>
      }
    >
      <CrmNavigation current="clientes" role={session.role} />
      {/* Con un cliente abierto se ve la ficha, no la lista: antes el link de Contabilidad dejaba la
          tabla de fichas arriba y parecía que no había pasado nada (5-dic). */}
      {abierto ? (
        <nav className="crm-volver" aria-label="Volver">
          <Link className="ghost-button" href={anio ? `/admin/clientes?anio=${anio}` : "/admin/clientes"} prefetch={false}>
            ‹ Todas las agencias
          </Link>
          <h2 className="crm-ficha-titulo">{abierto}</h2>
        </nav>
      ) : creating ? null : (
      <>
      <p className="muted">
        Abrí la ficha de una agencia para consultar sus servicios, reservas y datos fiscales.
      </p>

      <form method="get" action="/admin/clientes" className="admin-form-grid crm-search">
        <label>
          Buscar agencias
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
        {clients.length === 1 ? "1 agencia con ficha" : `${clients.length} agencias con ficha`}
        {soloEnViajes.length ? ` · ${soloEnViajes.length} ${soloEnViajes.length === 1 ? "agencia" : "agencias"} sólo en viajes especiales` : ""}
      </p>
      <div className="table-scroll">
        <table className="data-table" aria-label="Agencias con datos fiscales">
          <thead>
            <tr>
              <th>Agencia</th>
              <th>CUIT</th>
              <th>Condición fiscal</th>
              <th>Contacto</th>
              <th>Reservas</th>
              {verPlata && <th>Cuenta corriente</th>}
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
                <td><Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(client.name)}#reservas-derivadas`}
                  aria-label={`Ver reservas derivadas de ${client.name}`} prefetch={false}>{client.reservations}</Link></td>
                {verPlata && <td><BalanceSummary account={balances?.get(client.name)} /></td>}
                <td>
                  <div className="form-actions">
                    <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(client.name)}`} prefetch={false}>
                      Abrir ficha
                    </Link>
                    <CopyFiscalButton text={clientFiscalText(client)} />
                  </div>
                </td>
              </tr>
            ))}
            {clients.length === 0 ? (
              <tr>
                <td colSpan={verPlata ? 7 : 6}>
                  {query ? "No hay agencias que coincidan con la búsqueda." : "Todavía no hay agencias cargadas."}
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
              Estas agencias figuran en viajes especiales y todavía les falta la ficha fiscal.
              Entrá para ver sus viajes y cargarles una reserva o crear la ficha.
            </p>
          </header>
          <div className="table-scroll">
            <table className="data-table" aria-label="Agencias sólo en viajes especiales">
              <thead>
                <tr><th>Agencia</th><th>Viajes</th><th>Último viaje</th><th>Acciones</th></tr>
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

      {editing && <AgencyAccount agency={editing.name} bps={editing.commissionBps} showMoney={verPlata} />}
      {editing && <section className="plain-card admin-section cc-seccion" aria-label="Datos de la agencia">
        <h2>Contacto y datos fiscales</h2>
        <dl className="cc-ficha-datos">
          <dt>Contacto</dt><dd>{editing.contactName || "Sin cargar"}</dd>
          <dt>Teléfono</dt><dd>{editing.phone ? <a href={`tel:${editing.phone}`}>{editing.phone}</a> : "Sin cargar"}</dd>
          <dt>Email</dt><dd>{editing.email ? <a href={`mailto:${editing.email}`}>{editing.email}</a> : "Sin cargar"}</dd>
          <dt>Razón social</dt><dd>{editing.legalName || "Sin cargar"}</dd>
          <dt>CUIT</dt><dd>{editing.cuit || "Sin cargar"}</dd>
          {editing.taxCondition && <><dt>Condición fiscal</dt><dd>{editing.taxCondition}</dd></>}
          {editing.fiscalAddress && <><dt>Domicilio fiscal</dt><dd>{editing.fiscalAddress}</dd></>}
          {editing.notes && <><dt>Notas</dt><dd>{editing.notes}</dd></>}
        </dl>
        <CopyFiscalButton text={clientFiscalText(editing)} />
        <details><summary>Editar datos de la agencia</summary><ClientForm client={editing} /></details>
      </section>}
      {!editing && (creating || missing) && <ClientForm nombreSugerido={abierto || text(params.nombre).slice(0, 120)} />}

      {abierto ? (
        <section className="plain-card admin-section cc-seccion" aria-label="Reserva para esta agencia">
          <header>
            <h2>Reserva para {abierto}</h2>
            <p className="muted">
              {missing ? "Todavía no tiene ficha con datos fiscales. Podés cargar la reserva igual y crear la ficha después." : "Cargá una reserva y queda «derivada por» esta agencia."}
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

      {abierto && <ViajesDelCliente nombre={abierto} anio={anio} />}
    </AdminShell>
  );
}
