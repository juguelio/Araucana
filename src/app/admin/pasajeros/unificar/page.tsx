import "@/components/admin-list/listado.css";
import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { Paginador } from "@/components/admin-list/paginador";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { hrefDePagina, leerPagina, paginar } from "@/lib/admin/list-order";
import { prisma } from "@/lib/db/prisma";
import { contactFields, findPassengerMatches } from "@/lib/crm/passenger-matches";
import { GroupForm } from "./group-form";
import "../../crm.css";

const base = "/admin/pasajeros/unificar";
type Params = { page?: string; notice?: string };

export default async function UnificarPasajerosPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const rows = await prisma.passenger.findMany({ select: contactFields, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const groups = paginar(findPassengerMatches(rows), leerPagina(params.page), 10);
  return (
    <AdminShell role={user.role} eyebrow="CRM · Pasajeros" title="Unificar pasajeros"
      action={<Link href="/admin/pasajeros" className="ghost-button">Volver a pasajeros</Link>}>
      {params.notice === "unificados" && <p role="status">Se unificaron las fichas en un solo contacto.</p>}
      {params.notice === "revisar" && <p role="alert">Las fichas cambiaron. Revisá las coincidencias actuales antes de volver a unirlas.</p>}
      <p>Compará nombre y apellido, DNI y teléfono. Un teléfono compartido puede pertenecer a varias personas.</p>
      <p className="muted">{groups.total ? `${groups.total} ${groups.total === 1 ? "grupo para revisar" : "grupos para revisar"}` : "No hay fichas pendientes con coincidencias de nombre y apellido, DNI o teléfono."}</p>
      <FilasContinuas pagina={groups.page}>{groups.items.map(group => <GroupForm key={group.key + group.candidates.map(c => c.version).join()} group={group} />)}</FilasContinuas>
      <Paginador {...groups} etiqueta="coincidencias" hrefPagina={n => hrefDePagina(base, params, n)} />
    </AdminShell>
  );
}
