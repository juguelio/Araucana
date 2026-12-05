import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { clientFiscalText, getClient, listClients } from "@/lib/clients/referral-clients";
import { CrmNavigation } from "../crm-navigation";
import { ClientForm } from "./client-form";
import { PlataDeViajes } from "./corporativos/plata-de-viajes";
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
  const missing = editName && !editing;
  const notice = text(params.guardado) === "1" ? "Corporativo guardado." : missing ? "No encontramos ese corporativo." : undefined;

  return (
    <AdminShell
      role={session.role}
      title="CRM · Corporativos"
      eyebrow="Panel de administración"
      notice={notice}
      action={
        <>
          <Link className="ghost-button" href={`/admin/clientes/corporativos${anio ? `?anio=${anio}` : ""}`} prefetch={false}>
            Viajes especiales por cliente
          </Link>
          <Link className="button" href="/admin/clientes?nuevo=1" prefetch={false}>Nuevo corporativo</Link>
        </>
      }
    >
      <CrmNavigation current="clientes" role={session.role} />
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

      <p role="status">{clients.length === 1 ? "1 cliente" : `${clients.length} clientes`}</p>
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

      {creating || editing ? <ClientForm client={editing} nombreSugerido={creating ? text(params.nombre)?.slice(0, 120) : undefined} /> : null}

      {/* Lo que este cliente genera en viajes especiales: antes era una ficha aparte, con los mismos datos. */}
      {editing ? <PlataDeViajes nombre={editing.name} anio={anio} /> : null}
    </AdminShell>
  );
}
