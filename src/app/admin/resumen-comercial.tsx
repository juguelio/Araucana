import Link from "next/link";
import type { getAdminOperationsSummary } from "@/lib/booking/operations";

/**
 * Lo comercial del Panel, recortado a lo que Jugue pidió el 3-dic: los accesos rápidos y las cifras
 * se quedan; **Cobros se va** (la cola de comprobantes por validar y rechazados ya vive en
 * `/admin/reservas?payment=receipt-pending`, no hace falta repetirla abajo del calendario).
 */
type Operaciones = Awaited<ReturnType<typeof getAdminOperationsSummary>>;

/**
 * Lo que se abre todos los días, a un toque (3-dic: «que el Panel sea un atajo a todo el sistema»).
 * Son enlaces a pantallas que ya existen; los que tienen algo para atender se marcan.
 */
export function AccesosRapidos({ operaciones, flota, pedidosWeb = 0 }: {
  operaciones: Operaciones;
  /** Naves con papeles vencidos y choferes ausentes o con papeles vencidos, al día que se mira. */
  flota?: { navesRestringidas: number; choferesNoDisponibles: number };
  /** Pedidos de viaje especial que entraron por la web y todavía esperan cotización. */
  pedidosWeb?: number;
}) {
  const { receiptsPending, flightsWithoutVehicle, flightsWithoutVehicleProximos } = operaciones;
  const navesRestringidas = flota?.navesRestringidas ?? 0;
  const choferesNoDisponibles = flota?.choferesNoDisponibles ?? 0;
  return (
    <nav className="panel-quick" aria-label="Accesos rápidos">
      <Link className="panel-quick-link" href="/admin/aeropuerto" data-alerta={flightsWithoutVehicle > 0 || undefined}>
        <strong>Vuelos de hoy</strong>
        <span>
          {flightsWithoutVehicle === 0 ? "Hoy todos con unidad" : `${flightsWithoutVehicle} sin unidad hoy`}
          {flightsWithoutVehicleProximos.count > 0
            ? ` · ${flightsWithoutVehicleProximos.count} desde el ${flightsWithoutVehicleProximos.desde}`
            : ""}
        </span>
      </Link>
      {/* Una sola pantalla para reservar (19-nov): aeropuerto primero, después las rutas. */}
      <Link className="panel-quick-link" href="/admin/reservas/nueva">
        <strong>Reservar</strong>
        <span>Aeropuerto, Traful y demás rutas</span>
      </Link>
      <Link className="panel-quick-link" href="/admin/viajes-especiales/nuevo">
        <strong>Nuevo viaje especial</strong>
        <span>Presupuesto, recorrido y naves</span>
      </Link>
      {/* Pedidos que dejó el pasajero en la web: entran como viaje especial y hay que cotizarlos. */}
      <Link className="panel-quick-link" href="/admin/viajes-especiales?modo=listado&pedido=web" data-alerta={pedidosWeb > 0 || undefined}>
        <strong>Pedidos web</strong>
        <span>{pedidosWeb === 0 ? "Nada para cotizar" : `${pedidosWeb} para cotizar`}</span>
      </Link>
      <Link className="panel-quick-link" href="/admin/reservas?payment=receipt-pending" data-alerta={receiptsPending.count > 0 || undefined}>
        <strong>Comprobantes</strong>
        <span>{receiptsPending.count === 0 ? "Nada por validar" : `${receiptsPending.count} por validar`}</span>
      </Link>
      <Link className="panel-quick-link" href="/admin/naves/en-vivo" data-alerta={navesRestringidas > 0 || undefined}>
        <strong>Naves</strong>
        <span>{navesRestringidas ? `${navesRestringidas} con papeles vencidos` : "Papeles al día"}</span>
      </Link>
      <Link className="panel-quick-link" href="/admin/choferes" data-alerta={choferesNoDisponibles > 0 || undefined}>
        <strong>Choferes</strong>
        <span>{choferesNoDisponibles ? `${choferesNoDisponibles} no disponibles` : "Todos disponibles"}</span>
      </Link>
    </nav>
  );
}

/** Los pesos del panel, sin centavos: «$ 1.234.567». */
const pesosDelPanel = (cents: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(cents / 100);

/** Las cifras de siempre, más viajes especiales del mes. Sin la cola de cobros al lado. */
export function CifrasDelPanel({ operaciones, rutas, reservas, viajesEspeciales }: {
  operaciones: Operaciones; rutas: number; reservas: number;
  /** Viajes especiales del mes: lo acordado y lo que falta cobrar (5-dic). */
  viajesEspeciales?: { facturado: number; saldo: number; viajes: number };
}) {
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
        <span className="muted">Vuelos sin unidad · hoy</span>
        <strong>{flightsWithoutVehicle}</strong>
      </Link>
      {viajesEspeciales ? (
        <Link className="admin-card panel-stat" href="/admin/contabilidad?seccion=viajes" data-alerta={viajesEspeciales.saldo > 0 || undefined}>
          <span className="muted">Viajes especiales · mes</span>
          <strong>{pesosDelPanel(viajesEspeciales.facturado)}</strong>
          <small className="muted">{viajesEspeciales.viajes} {viajesEspeciales.viajes === 1 ? "viaje" : "viajes"} · falta {pesosDelPanel(viajesEspeciales.saldo)}</small>
        </Link>
      ) : null}
    </section>
  );
}
