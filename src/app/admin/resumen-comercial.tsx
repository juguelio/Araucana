import Link from "next/link";
import { formatCurrency } from "@/lib/admin/salary";
import type { AdminReceiptRow, getAdminOperationsSummary } from "@/lib/booking/operations";

/**
 * Lo comercial del Panel de siempre (accesos, cifras, cobros y próximas salidas), igual que antes:
 * el Panel operativo de la Jornada se sumó arriba sin sacar nada (1-dic).
 */
type Operaciones = Awaited<ReturnType<typeof getAdminOperationsSummary>>;

const cuando = new Intl.DateTimeFormat("es-AR", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "America/Argentina/Salta"
});

function FilaComprobante({ item }: { item: AdminReceiptRow }) {
  return (
    <li>
      {/* Cada fila abre la reserva: antes había que ir a la lista y buscarla por el código. */}
      <Link className="panel-item-main" href={`/admin/reservas/${item.code}`}>
        {item.passenger}
        <span className="panel-item-code">{item.code}</span>
      </Link>
      <span className="panel-item-meta">
        {formatCurrency(item.amountCents, item.currency)}
        {item.uploadedAt ? ` · subido ${cuando.format(item.uploadedAt)}` : ""}
      </span>
    </li>
  );
}

/** Lo que se abre todos los días, a un toque. Son enlaces a pantallas que ya existen. */
export function AccesosRapidos({ operaciones }: { operaciones: Operaciones }) {
  const { receiptsPending, flightsWithoutVehicle } = operaciones;
  return (
    <nav className="panel-quick" aria-label="Accesos rápidos">
      <Link className="panel-quick-link" href="/admin/aeropuerto">
        <strong>Vuelos de hoy</strong>
        <span>{flightsWithoutVehicle === 0 ? "Todos con unidad" : `${flightsWithoutVehicle} sin unidad`}</span>
      </Link>
      {/* Una sola pantalla para reservar (19-nov): aeropuerto primero, después las rutas. */}
      <Link className="panel-quick-link" href="/admin/reservas/nueva">
        <strong>Reservar</strong>
        <span>Aeropuerto, Traful y demás rutas</span>
      </Link>
      <Link className="panel-quick-link" href="/admin/reservas?payment=receipt-pending" data-alerta={receiptsPending.count > 0 || undefined}>
        <strong>Comprobantes por validar</strong>
        <span>{receiptsPending.count === 0 ? "Nada pendiente" : `${receiptsPending.count} esperando`}</span>
      </Link>
    </nav>
  );
}

export function ResumenComercial({ operaciones, rutas, reservas }: { operaciones: Operaciones; rutas: number; reservas: number }) {
  const { receiptsPending, receiptsRejected, upcomingDepartures, flightsWithoutVehicle } = operaciones;
  const pendientes = receiptsPending.count + receiptsRejected.count;

  return (
    <div className="panel-comercial">
      <section className="admin-grid panel-stats" aria-label="Cifras comerciales">
        <Link className="admin-card panel-stat" href="/admin/rutas">
          <span className="muted">Rutas publicadas</span>
          <strong>{rutas}</strong>
        </Link>
        <Link className="admin-card panel-stat" href="/admin/reservas">
          <span className="muted">Reservas registradas</span>
          <strong>{reservas}</strong>
        </Link>
        <Link className="admin-card panel-stat" href="/admin/aeropuerto" data-alerta={flightsWithoutVehicle > 0 || undefined}>
          <span className="muted">Vuelos sin unidad</span>
          <strong>{flightsWithoutVehicle}</strong>
        </Link>
      </section>

      <section className="panel-section" id="cobros">
        <div className="panel-section-head">
          <h2>Cobros</h2>
          <p>{pendientes === 0 ? "Nada pendiente en este momento." : `${pendientes} ${pendientes === 1 ? "reserva espera" : "reservas esperan"} una respuesta.`}</p>
        </div>

        <div className="panel-queues">
          <article className="admin-card panel-queue">
            <header className="panel-queue-head">
              <span className="muted">Comprobantes por validar</span>
              <strong className={receiptsPending.count > 0 ? "panel-count is-pending" : "panel-count"}>{receiptsPending.count}</strong>
            </header>
            {receiptsPending.items.length ? (
              <ul className="panel-list">
                {receiptsPending.items.map((item) => (
                  <FilaComprobante item={item} key={item.code} />
                ))}
              </ul>
            ) : (
              <p className="panel-empty">Sin comprobantes esperando validación.</p>
            )}
            <Link className="panel-link" href="/admin/reservas?payment=receipt-pending">
              Ver la lista{receiptsPending.count > receiptsPending.items.length ? ` (${receiptsPending.count})` : ""} →
            </Link>
          </article>

          <article className="admin-card panel-queue">
            <header className="panel-queue-head">
              <span className="muted">Comprobantes rechazados</span>
              <strong className={receiptsRejected.count > 0 ? "panel-count is-rejected" : "panel-count"}>{receiptsRejected.count}</strong>
            </header>
            {receiptsRejected.items.length ? (
              <ul className="panel-list">
                {receiptsRejected.items.map((item) => (
                  <FilaComprobante item={item} key={item.code} />
                ))}
              </ul>
            ) : (
              <p className="panel-empty">Ningún comprobante rechazado.</p>
            )}
            <Link className="panel-link" href="/admin/reservas?payment=rejected">
              Ver la lista{receiptsRejected.count > receiptsRejected.items.length ? ` (${receiptsRejected.count})` : ""} →
            </Link>
          </article>
        </div>
      </section>

      <section className="panel-section">
        <div className="panel-section-head">
          <h2>Próximas salidas</h2>
          <p>Ocupados sobre los asientos de cada unidad, sin contar reservas canceladas.</p>
        </div>

        <article className="admin-card panel-departures">
          {upcomingDepartures.length ? (
            <ul className="panel-list">
              {upcomingDepartures.map((departure) => (
                <li key={departure.id}>
                  <span className="panel-when">{cuando.format(departure.departureAt)}</span>
                  <span className="panel-item-main">
                    {departure.routeLabel} · {departure.vehicle}
                  </span>
                  <span className={departure.occupied >= departure.capacity ? "panel-seats is-full" : "panel-seats"}>
                    {departure.occupied}/{departure.capacity}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="panel-empty">No hay salidas cargadas para los próximos días.</p>
          )}
          <Link className="panel-link" href="/admin/rutas">
            Gestionar rutas y salidas →
          </Link>
        </article>
      </section>
    </div>
  );
}
