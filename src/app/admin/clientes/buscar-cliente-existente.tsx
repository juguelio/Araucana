import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { clientesSoloEnViajes } from "@/lib/clients/referral-clients";

export async function BuscarClienteExistente({ query }: { query: string }) {
  const fichas = query ? await prisma.referralAgency.findMany({ select: { name: true } }) : [];
  const candidatos = query ? await clientesSoloEnViajes(prisma, fichas.map(ficha => ficha.name), query) : [];

  return <section className="plain-card admin-section" aria-labelledby="buscar-cliente">
    <h2 id="buscar-cliente">Usar un cliente existente</h2>
    <form method="get" action="/admin/clientes" className="admin-form-grid">
      <input type="hidden" name="nuevo" value="1" />
      <label>Nombre del cliente de viajes especiales
        <input name="buscar" type="search" defaultValue={query} maxLength={120} required />
      </label>
      <div className="form-actions"><button className="ghost-button" type="submit">Buscar cliente</button></div>
    </form>
    {query && (candidatos.length ? <ul>{candidatos.map(c => <li key={c.nombre}>
      <Link className="table-link" prefetch={false} href={`/admin/clientes?${new URLSearchParams({ nuevo: "1", cliente: c.nombre })}`}>{c.nombre}</Link>
      {" · "}{c.viajes} {c.viajes === 1 ? "viaje" : "viajes"}
    </li>)}</ul> : <p role="status">No hay clientes pendientes de alta que coincidan con la búsqueda.</p>)}
  </section>;
}
