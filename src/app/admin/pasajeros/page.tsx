import "@/components/admin-list/listado.css";
import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import { listCrmPassengers, passengerColumns, type PassengerColumn } from "@/lib/crm/list-passengers";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { EncabezadoOrdenable, OrdenOculto } from "@/components/admin-list/encabezado-ordenable";
import { Paginador } from "@/components/admin-list/paginador";
import { hrefDePagina, leerOrden, leerPagina, type OrdenDeListado } from "@/lib/admin/list-order";
import { CrmNavigation } from "../crm-navigation";

const SEARCH_LIMIT = 120;
const BASE = "/admin/pasajeros";

const POR_DEFECTO: OrdenDeListado<PassengerColumn> = { columna: "alta", direccion: "desc" };

export default async function AdminPassengersPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[]; orden?: string | string[]; dir?: string | string[] }>;
}) {
  const sessionUser = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, SEARCH_LIMIT) : "";
  const requestedPage = leerPagina(params.page);
  const orden = leerOrden(passengerColumns, POR_DEFECTO, {
    orden: typeof params.orden === "string" ? params.orden : undefined,
    dir: typeof params.dir === "string" ? params.dir : undefined
  });
  const { passengers, range: rango } = await listCrmPassengers(prisma, query, requestedPage, orden);
  const { total } = rango;

  return (
    <AdminShell role={sessionUser.role} title="CRM · Pasajeros" eyebrow="Panel de administración"
      action={<Link className="button" href="/admin/pasajeros/unificar" prefetch={false}>Unificar pasajeros</Link>}>
      <CrmNavigation current="pasajeros" role={sessionUser.role} />
      <p className="muted">Cada contacto unificado cuenta una vez. Una reserva puede incluir acompañantes.</p>
      <form method="get" action="/admin/pasajeros" className="admin-form-grid crm-search">
        <OrdenOculto orden={orden} />
        <label>
          Buscar pasajeros
          <input type="search" name="q" defaultValue={query} maxLength={SEARCH_LIMIT} placeholder="Nombre, email, teléfono o documento" />
        </label>
        <div className="form-actions">
          <button className="button" type="submit">Buscar</button>
          {query && <Link className="ghost-button" href="/admin/pasajeros">Limpiar búsqueda</Link>}
        </div>
      </form>
      <p role="status">{total === 1 ? "1 contacto" : `${total} contactos`}</p>
      <div className="table-scroll listado-panel">
        <table className="data-table" aria-label="Pasajeros del CRM">
          <thead><tr>
            <EncabezadoOrdenable etiqueta="Pasajero" columna="pasajero" orden={orden} base={BASE} params={params} />
            <th>Documento</th>
            <EncabezadoOrdenable etiqueta="Email" columna="email" orden={orden} base={BASE} params={params} />
            <EncabezadoOrdenable etiqueta="Teléfono" columna="telefono" orden={orden} base={BASE} params={params} />
            <EncabezadoOrdenable etiqueta="Reservas" columna="reservas" orden={orden} base={BASE} params={params} />
            <th>Excursiones</th>
            <th>Última reserva de traslado</th>
          </tr></thead>
          <tbody><FilasContinuas pagina={rango.page}>
            {passengers.map((passenger) => (
              <tr key={passenger.id}>
                <th scope="row" data-label="Pasajero"><Link className="table-link" href={`/admin/pasajeros/${passenger.id}`} prefetch={false}>{passenger.firstName} {passenger.lastName}</Link></th>
                <td data-label="Documento">{passenger.documentId ? `${passenger.documentType} ${passenger.documentId}` : "—"}</td>
                <td data-label="Email">{passenger.email || "—"}</td>
                <td data-label="Teléfono">{passenger.phone}</td>
                <td data-label="Reservas">{passenger.reservations}</td>
                <td data-label="Excursiones">{passenger.excursions}</td>
                <td data-label="Última reserva de traslado">{passenger.latestCode ? (
                  <Link className="table-link" href={`/admin/reservas/${passenger.latestCode}`} prefetch={false}>Ver reserva {passenger.latestCode}</Link>
                ) : "—"}</td>
              </tr>
            ))}
            {passengers.length === 0 && (
              <tr><td colSpan={7}>{query ? "No hay pasajeros que coincidan con la búsqueda." : "Todavía no hay pasajeros registrados."}</td></tr>
            )}
          </FilasContinuas></tbody>
        </table>
      </div>
      <Paginador {...rango} hrefPagina={(n) => hrefDePagina(BASE, params, n)} etiqueta="pasajeros" />
    </AdminShell>
  );
}
