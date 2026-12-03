import Link from "next/link";
import type { getAdminOperationsSummary } from "@/lib/booking/operations";

/**
 * Lo comercial del Panel, recortado a lo que Jugue pidió el 3-dic: los accesos rápidos y las cifras
 * se quedan; **Cobros se va** (la cola de comprobantes por validar y rechazados ya vive en
 * `/admin/reservas?payment=receipt-pending`, no hace falta repetirla abajo del calendario).
 */
type Operaciones = Awaited<ReturnType<typeof getAdminOperationsSummary>>;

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

/** Las tres cifras de siempre. Sin la cola de cobros al lado. */
export function CifrasDelPanel({ operaciones, rutas, reservas }: { operaciones: Operaciones; rutas: number; reservas: number }) {
  const { flightsWithoutVehicle } = operaciones;
  return (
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
  );
}
