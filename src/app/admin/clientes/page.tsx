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

type Params = Promise<{ month?: string | string[]; viajes?: string | string[]; q?: string | string[]; cliente?: string | string[]; nuevo?: string | string[]; nombre?: string | string[]; guardado?: string | string[]; anio?: string | string[] }>;

function text(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

export default async function AdminClientsPage({ searchParams }: { searchParams: Params }) {
  const session = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const query = text(params.q).slice(0, 120);
  const incluirSinFicha = text(params.viajes) === "1";
  const editName = text(params.cliente);
  const anio = leerAnio(text(params.anio) || undefined);
  const mesDeCuenta = text(params.month);
  const periodoDeCuenta: Record<string, string> = /^\d{4}-(0[1-9]|1[0-2])$/.test(mesDeCuenta) ? { month: mesDeCuenta } : { anio: String(anio) };
  const creating = text(params.nuevo) === "1";
  const [clients, editing] = await Promise.all([
    editName || creating ? Promise.resolve([]) : listClients(prisma, query),
    editName ? getClient(prisma, editName) : Promise.resolve(null)
  ]);
  const verPlata = isAdminRole(session.role);
  const names = clients.map(c => c.name);
  const [soloEnViajes, balances] = await Promise.all([
    !incluirSinFicha || editName || creating ? [] : clientesSoloEnViajes(prisma, names, query),
    verPlata && names.length ? listAgencyBalances(names) : undefined
  ]);
  const directorio = [
    ...clients.map(ficha => ({ nombre: ficha.name, ficha, viajes: null })),
    ...soloEnViajes.map(viajes => ({ nombre: viajes.nombre, ficha: null, viajes }))
  ].sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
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
        <label className="checkbox-row">
          <input type="checkbox" name="viajes" value="1" defaultChecked={incluirSinFicha} />
          Incluir clientes de viajes especiales sin ficha de agencia
        </label>
        <div className="form-actions">
          <button className="button" type="submit">Buscar</button>
          {query || incluirSinFicha ? <Link className="ghost-button" href="/admin/clientes">Limpiar búsqueda</Link> : null}
        </div>
      </form>

      <p role="status">
        {directorio.length} {incluirSinFicha ? (directorio.length === 1 ? "resultado" : "resultados") : (directorio.length === 1 ? "agencia" : "agencias")}
      </p>
      <div className="table-scroll">
        <table className="data-table" aria-label="Directorio de agencias">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>CUIT</th>
              <th>Condición fiscal</th>
              <th>Contacto</th>
              <th>Reservas</th>
              {verPlata && <th>Cuenta corriente</th>}
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {directorio.map(({ nombre, ficha: client, viajes }) => (
              <tr key={nombre}>
                <th scope="row">
                  {nombre}
                  {viajes && <small className="muted">Cliente de viajes especiales · sin ficha de agencia</small>}
                  {viajes && <small>{viajes.viajes} {viajes.viajes === 1 ? "viaje" : "viajes"}
                    {viajes.ultimo && ` · Último el ${viajes.ultimo.toISOString().slice(0, 10).split("-").reverse().join("/")}`}</small>}
                  {client?.legalName ? <small className="muted">{client.legalName}</small> : null}
                </th>
                <td>{client?.cuit || "—"}</td>
                <td>{client?.taxCondition || "—"}</td>
                <td>
                  {client && (client.contactName || client.email || client.phone) ? (
                    <>
                      {client.contactName ? <strong>{client.contactName}</strong> : null}
                      {client.email ? <span>{client.email}</span> : null}
                      {client.phone ? <span>{client.phone}</span> : null}
                    </>
                  ) : "—"}
                </td>
                <td>{client ? <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(client.name)}#reservas-derivadas`}
                  aria-label={`Ver reservas derivadas de ${client.name}`} prefetch={false}>{client.reservations}</Link> : "—"}</td>
                {verPlata && <td>{client ? <BalanceSummary account={balances?.get(nombre)} /> : "—"}</td>}
                <td>
                  <div className="form-actions">
                    <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(nombre)}&anio=${anio}`} prefetch={false}>
                      {client ? "Abrir ficha" : "Ver cliente"}
                    </Link>
                    {client ? <CopyFiscalButton text={clientFiscalText(client)} /> :
                      <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(nombre)}&nuevo=1&anio=${anio}`} prefetch={false}>Crear ficha</Link>}
                  </div>
                </td>
              </tr>
            ))}
            {directorio.length === 0 ? (
              <tr>
                <td colSpan={verPlata ? 7 : 6}>
                  {query ? "No hay coincidencias para esta búsqueda." : "Todavía no hay agencias cargadas."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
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
