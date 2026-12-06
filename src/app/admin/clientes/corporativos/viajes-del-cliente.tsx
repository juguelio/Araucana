import Link from "next/link";
import { FECHA, ESTADOS, hrefFicha } from "./formato";
import { viajesOperativosDelCliente } from "./datos";

export async function ViajesDelCliente({ nombre, anio }: { nombre: string; anio: number }) {
  const viajes = await viajesOperativosDelCliente(nombre, anio);
  return <section className="plain-card admin-section cc-seccion" aria-labelledby="crm-actividad">
    <header><h2 id="crm-actividad">Actividad de viajes · {anio}</h2>
      <nav className="form-actions" aria-label="Año de actividad">
        {anio > 2000 && <Link className="table-link" href={hrefFicha(nombre, anio - 1, "reservas")}>‹ {anio - 1}</Link>}
        {anio < 2100 && <Link className="table-link" href={hrefFicha(nombre, anio + 1, "reservas")}>{anio + 1} ›</Link>}
      </nav>
    </header>
    {viajes.length ? <div className="cc-tabla-scroll"><table className="data-table cc-tabla" aria-label="Actividad de viajes">
      <thead><tr><th>Fecha</th><th>Destino</th><th>Pasajeros</th><th>Estado</th></tr></thead>
      <tbody>{viajes.map((v) => <tr key={v.id}>
        <td data-l="Fecha">{FECHA.format(v.serviceDate)}</td>
        <td data-l="Destino">{v.destinationSearch.split("\n").filter(Boolean).join(" · ") || "Sin destino"}</td>
        <td data-l="Pasajeros">{v.passengers ?? "—"}</td><td data-l="Estado">{ESTADOS[v.status] ?? v.status}</td>
      </tr>)}</tbody>
    </table></div> : <p className="muted">Sin viajes especiales en {anio}.</p>}
  </section>;
}
