import Link from "next/link";
import { claveDeCliente, plataDelViaje } from "@/lib/clients/clientes-corporativos";
import { FECHA, ESTADOS, plata } from "./formato";
import { viajesDelCliente } from "./datos";
import "./corporativos.css";

/**
 * Los viajes de un cliente corporativo, uno por fila. La secretaría ve fecha, destino, pasajeros,
 * estado y factura; los importes (acordado, cobrado, falta) sólo para administración y super
 * administración, que es dato de la empresa (5-dic).
 */
export async function ViajesDelCliente({ nombre, verPlata, anio }: { nombre: string; verPlata: boolean; anio?: number }) {
  const clave = claveDeCliente(nombre);
  const todos = clave ? await viajesDelCliente((escrito) => claveDeCliente(escrito) === clave) : [];
  const viajes = anio ? todos.filter((v) => v.serviceDate.getUTCFullYear() === anio) : todos;

  if (!todos.length) {
    return (
      <section className="plain-card admin-section cc-seccion" id="viajes-del-cliente" aria-labelledby="cc-viajes-vacio">
        <header>
          <h2 id="cc-viajes-vacio">Viajes del cliente</h2>
          <p className="muted">Todavía no tiene viajes especiales cargados a este nombre.</p>
        </header>
      </section>
    );
  }

  return (
    <section className="plain-card admin-section cc-seccion" id="viajes-del-cliente" aria-labelledby="cc-viajes">
      <header>
        <h2 id="cc-viajes">
          {anio ? `Viajes de ${anio}` : "Viajes del cliente"} · {viajes.length}
          {anio && viajes.length !== todos.length ? <small className="muted"> de {todos.length} en total</small> : null}
        </h2>
        <p className="muted">
          Del más nuevo al más viejo. Tocá uno para abrir el viaje{verPlata ? ", cargar un pago o la factura" : ""}.
        </p>
      </header>
      {viajes.length ? (
        <div className="cc-tabla-scroll">
          <table className="data-table cc-tabla cc-viajes">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Destino</th>
                <th>Pas.</th>
                <th>Estado</th>
                {verPlata ? <><th>Acordado</th><th>Cobrado</th><th>Falta</th></> : null}
                <th>Factura</th>
              </tr>
            </thead>
            <tbody>
              {viajes.map((v) => {
                const p = plataDelViaje(v);
                return (
                  <tr key={v.id} data-no-suma={p.noSuma || undefined}>
                    <td data-l="Fecha" className="cc-num"><Link href={`/admin/viajes-especiales/${v.id}`}>{FECHA.format(v.serviceDate)}</Link></td>
                    <td data-l="Destino">{v.destino}</td>
                    <td data-l="Pasajeros" className="cc-num">{v.pasajeros ?? "—"}</td>
                    <td data-l="Estado">{ESTADOS[v.status] ?? v.status}{v.billingMode === "ACCOUNT" ? <small className="muted"> · cuenta corriente</small> : null}</td>
                    {verPlata ? (
                      <>
                        <td data-l="Acordado" className="cc-num">{p.noSuma ? "—" : p.facturado == null ? <span className="muted">por confirmar</span> : plata(p.facturado, v.currency)}</td>
                        <td data-l="Cobrado" className="cc-num">{p.noSuma ? "—" : plata(p.cobrado, v.currency)}</td>
                        <td data-l="Falta" className="cc-num" data-debe={(p.saldo ?? 0) > 0 || undefined}>{p.noSuma || p.saldo == null ? "—" : plata(p.saldo, v.currency)}</td>
                      </>
                    ) : null}
                    <td data-l="Factura">{v.invoice ?? <span className="muted">sin factura</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">Sin viajes en {anio}.</p>}
    </section>
  );
}
