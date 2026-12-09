import Link from "next/link";
import { EncabezadoOrdenable, OrdenOculto } from "@/components/admin-list/encabezado-ordenable";
import { hrefConOrden, leerOrden, ordenarEnMemoria } from "@/lib/admin/list-order";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import { clientFiscalText, getClient, listClients } from "@/lib/clients/referral-clients";
import { CrmNavigation } from "../crm-navigation";
import { AgencyAccount, AgencyServices, BalanceSummary, listAgencyBalances } from "./agency-account";
import { AgencyModal } from "./agency-modal";
import { AgencyIntegration } from "./agency-integration";
import { AgencyReservations } from "./agency-reservations";
import "@/components/concesiones-nav.css";
import { BuscarClienteExistente } from "./buscar-cliente-existente";
import { ClientForm } from "./client-form";
import "./corporativos/corporativos.css";
import { ViajesDelCliente } from "./corporativos/viajes-del-cliente";
import { contactoDeViajes, leerAnio } from "./corporativos/datos";
import { hrefReservasAgencia } from "./corporativos/formato";
import { CopyFiscalButton } from "./copy-fiscal-button";

export const dynamic = "force-dynamic";

const base = "/admin/clientes";
const columnas = ["nombre", "cuit", "fiscal", "contacto", "reservas"] as const;
type Columna = typeof columnas[number] | "saldo" | "saldoUSD";

type Params = Promise<{ vista?: string | string[]; orden?: string | string[]; dir?: string | string[]; month?: string | string[]; buscar?: string | string[]; q?: string | string[]; cliente?: string | string[]; nuevo?: string | string[]; nombre?: string | string[]; guardado?: string | string[]; anio?: string | string[] }>;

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
  const verPlata = isAdminRole(session.role);
  const names = clients.map(c => c.name);
  const [balances, contacto] = await Promise.all([
    verPlata && names.length ? listAgencyBalances(names) : undefined,
    editName && !editing ? contactoDeViajes(editName) : null
  ]);
  const conDolares = verPlata && (text(params.orden) === "saldoUSD" ||
    Array.from(balances?.values() ?? []).some(account => account.totals.has("USD")));
  const visibles: Columna[] = [...columnas];
  if (verPlata) visibles.push("saldo");
  if (conDolares) visibles.push("saldoUSD");
  const orden = leerOrden(visibles, { columna: "nombre", direccion: "asc" }, { orden: text(params.orden), dir: text(params.dir) });
  const filas = ordenarEnMemoria(clients, orden, {
    nombre: c => c.name,
    cuit: c => c.cuit?.replace(/\D/g, ""),
    fiscal: c => c.taxCondition,
    contacto: c => c.contactName || c.email || c.phone,
    reservas: c => c.reservations,
    saldo: c => balances?.get(c.name)?.totals.get("ARS")?.balance,
    saldoUSD: c => balances?.get(c.name)?.totals.get("USD")?.balance
  });
  const encabezado = (etiqueta: string, columna: Columna) =>
    <EncabezadoOrdenable etiqueta={etiqueta} columna={columna} orden={orden} base={base} params={params} />;
  const missing = editName && !editing;
  // Un cliente de viajes especiales puede no tener ficha todavía: se muestra igual, con sus viajes y
  // el botón para crear la ficha. Antes caía en «no encontramos» y no se veía nada (5-dic).
  const abierto = editing?.name || editName;
  const tabs = [
    ...(verPlata ? [{ id: "cuenta", label: "Cuenta corriente" }] : []),
    { id: "reservas", label: `Reservas (${editing?.reservations ?? 0})` },
    { id: "servicios", label: verPlata ? "Servicios y tarifas" : "Servicios" },
    { id: "datos", label: "Datos de agencia" },
    ...(verPlata ? [{ id: "integracion", label: "Integración web" }] : [])
  ];
  const vista = tabs.find(tab => tab.id === text(params.vista))?.id ?? (verPlata ? "cuenta" : "datos");
  const notice = text(params.guardado) === "1" ? "Agencia guardada." : undefined;

  return (
    <AdminShell
      role={session.role}
      title={editing?.name || "CRM · Agencias"}
      eyebrow={editing ? "CRM · Agencias" : "Panel de administración"}
      notice={notice}
      action={editing ? <Link className="ghost-button" href={`/admin/clientes?anio=${anio}`} prefetch={false}>‹ Todas las agencias</Link> : (
        <>
          {verPlata ? (
            <Link className="ghost-button" href={abierto ? `/admin/contabilidad?${new URLSearchParams({ seccion: "viajes", cliente: abierto, ...periodoDeCuenta })}` : "/admin/contabilidad?seccion=viajes"} prefetch={false}>
              {abierto ? "Ver contabilidad de viajes especiales" : "Contabilidad de viajes especiales"}
            </Link>
          ) : null}
          {verPlata && <Link className="ghost-button" href="/admin/clientes/historial">Historial</Link>}
          <Link className="button" href="/admin/clientes?nuevo=1" prefetch={false}>Nueva agencia</Link>
        </>
      )}
    >
      {!editing && <CrmNavigation current="clientes" role={session.role} />}
      {/* Con un cliente abierto se ve la ficha, no la lista: antes el link de Contabilidad dejaba la
          tabla de fichas arriba y parecía que no había pasado nada (5-dic). */}
      {editing ? <nav className="cn-modulo-nav" aria-label="Ficha de agencia">{tabs.map(tab =>
        <Link key={tab.id} href={`${base}?${new URLSearchParams({ cliente: editing.name, anio: String(anio), ...periodoDeCuenta, vista: tab.id })}`}
          scroll={false} prefetch={false} aria-current={vista === tab.id ? "page" : undefined}>{tab.label}</Link>)}</nav> : abierto ? (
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

      <form method="get" action={base} className="admin-form-grid crm-search">
        <OrdenOculto orden={orden} />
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
          {query ? <Link className="ghost-button" href={hrefConOrden(base, { ...params, q: undefined }, orden)}>Limpiar búsqueda</Link> : null}
        </div>
      </form>

      <p role="status">
        {clients.length} {clients.length === 1 ? "agencia" : "agencias"}
      </p>
      <div className="table-scroll">
        <table className="data-table" aria-label="Directorio de agencias">
          <thead>
            <tr>
              {encabezado("Nombre", "nombre")}
              {encabezado("CUIT", "cuit")}
              {encabezado("Condición fiscal", "fiscal")}
              {encabezado("Contacto", "contacto")}
              {encabezado("Reservas", "reservas")}
              {verPlata && encabezado(conDolares ? "Cuenta corriente (ARS)" : "Cuenta corriente", "saldo")}
              {conDolares && encabezado("Cuenta corriente (USD)", "saldoUSD")}
            </tr>
          </thead>
          <tbody>
            {filas.map((client) => (
              <tr key={client.name}>
                <th scope="row">
                  <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(client.name)}&anio=${anio}`} prefetch={false}>
                    {client.name}
                  </Link>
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
                <td><Link className="table-link" href={hrefReservasAgencia(client.name)}
                  aria-label={`Ver reservas derivadas de ${client.name}`} prefetch={false}>{client.reservations}</Link></td>
                {verPlata && <td><BalanceSummary account={balances?.get(client.name)} currency="ARS" /></td>}
                {conDolares && <td><BalanceSummary account={balances?.get(client.name)} currency="USD" /></td>}
              </tr>
            ))}
            {clients.length === 0 ? (
              <tr>
                <td colSpan={visibles.length}>
                  {query ? "No hay coincidencias para esta búsqueda." : "Todavía no hay agencias cargadas."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      </>
      )}

      {editing && verPlata && vista === "cuenta" && <AgencyAccount agency={editing.name} bps={editing.commissionBps} />}
      {editing && vista === "servicios" && <AgencyServices agency={editing.name} bps={editing.commissionBps} showMoney={verPlata} />}
      {editing && vista === "reservas" && <AgencyReservations agencyName={editing.name} />}
      {editing && verPlata && vista === "integracion" && <AgencyIntegration agencyName={editing.name} email={editing.email} />}
      {editing && vista === "datos" && <section className="plain-card admin-section cc-seccion" aria-label="Datos de la agencia">
        <header className="agencia-cabecera"><h2>Contacto y datos fiscales</h2>
          <AgencyModal label="Editar datos de la agencia" agency={editing.name}><ClientForm client={editing} /></AgencyModal>
        </header>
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
      </section>}
      {creating && !abierto && <BuscarClienteExistente query={text(params.buscar).slice(0, 120)} />}
      {!editing && (creating || missing) && <ClientForm key={abierto || "nueva"} nombreSugerido={abierto || text(params.nombre).slice(0, 120)} contactoSugerido={contacto} desdeCliente={Boolean(creating && editName)} />}

      {missing && !creating ? (
        <section className="plain-card admin-section cc-seccion" aria-label="Reserva para esta agencia">
          <header>
            <h2>Reserva para {abierto}</h2>
            <p className="muted">
              Todavía no tiene ficha con datos fiscales. Podés cargar la reserva y crear la ficha después.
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

      {editing && vista === "reservas" && <div className="form-actions cc-seccion">
        <Link className="ghost-button" href={`/admin/viajes-especiales/nuevo?cliente=${encodeURIComponent(abierto)}`}>Nuevo viaje especial</Link>
        {verPlata && <Link className="ghost-button" href={`/admin/contabilidad?${new URLSearchParams({ seccion: "viajes", cliente: abierto, ...periodoDeCuenta })}`}>Contabilidad de viajes especiales</Link>}
      </div>}
      {abierto && (!editing || vista === "reservas") && <ViajesDelCliente nombre={abierto} anio={anio} />}
    </AdminShell>
  );
}
