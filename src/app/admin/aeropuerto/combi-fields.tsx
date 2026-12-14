import { butacasParaAeropuerto } from "@/lib/airport/capacity";
import { cupoDeRecorrida } from "@/lib/airport/recorrida-capacity";
import { FleetAssignmentForm } from "../fleet-assignment-form";
import { RowModal } from "../reservas/row-modal";
import { assignVehicleAction, removeAssignmentAction } from "./actions";
import { SelectorNaveYChofer, type ChoferOpcion } from "@/components/asignar-flota/selector-nave-chofer";
import { tituloDeNave } from "@/lib/fleet/titulo-de-nave";
import { horarioVisibleDelVuelo } from "@/lib/airport/effective-time";
import { airportServiceWindow } from "@/lib/airport/service-window";
import { ocupacionEnVentana, type Ocupacion } from "@/lib/fleet/ocupacion";
import type { NaveElegible } from "./nave-buscador";
import { NAVES_STEP_FIELD, ORDER_RETURN_FIELD } from "./return-to-order";
import type { vueloParaSelector } from "./combi-modal";
import "./aeropuerto.css";
import "./combi-modal.css";

type Vuelo = ReturnType<typeof vueloParaSelector>;
type Chofer = { id: string; name: string | null; email: string };
export const nombreDeChofer = (chofer: { name: string | null; email: string }) => chofer.name?.trim() || chofer.email;

export function CombiDelVueloModal({ vuelo, naves, choferes, trigger, triggerLabel, triggerClassName, resetKey, volverAOrden, recorrida = [], paso, ocupacion = [], cupo, fieldsOnly, fleetReturn, privateId, initialDriverId, initialVehicleId }: {
  initialDriverId?: string; initialVehicleId?: string;
  fieldsOnly?: boolean; privateId?: string;
  fleetReturn?: string;
  vuelo: Vuelo;
  naves: NaveElegible[];
  choferes: ChoferOpcion[];
  trigger: string;
  triggerLabel: string;
  triggerClassName: string;
  /** Cambia después de guardar (el aviso de la URL) para que el modal se cierre y vuelva limpio. */
  resetKey: string;
  volverAOrden?: string;
  /** Los números de los otros vuelos de la recorrida, para el título. */
  recorrida?: string[];
  /**
   * Paso 2 de coordinar una recorrida: el modal se abre solo y queda abierto mientras se suman, quitan
   * o cambian naves. `listoHref` cierra el paso (vuelve al tablero sin el modal).
   */
  paso?: { listoHref: string };
  /** Lo que ocupa naves y choferes ese día (`cargarOcupacionDelDia`), para marcar quién está libre. */
  ocupacion?: Ocupacion[];
  cupo?: { ocupados: number; capacidad: number; lugaresAsignados: number; naves: number; faltan?: number };
}) {
  // Sugerir la nave del chofer sólo al agregar otro vuelo, sin duplicar su asignación actual.
  const choferInicial = choferes.find(c => c.id === initialDriverId)?.id;
  const nuevaVuelta = choferInicial && !vuelo.assignments.some(a => a.driverId === choferInicial);
  const naveInicial = nuevaVuelta && !vuelo.assignments.some(a => a.vehicleId === initialVehicleId)
    ? naves.find(n => n.id === initialVehicleId)?.id : undefined;
  const compartidas = vuelo.assignments.filter(a => !a.privateReservationId);
  const privadas = vuelo.reservations.filter(r => r.flightId === vuelo.id && r.isPrivate && r.reservation.status !== "CANCELLED");
  const gruposPrivados = privadas.filter(r => !privateId || r.reservationId === privateId).map(r => ({
    detalle: r, asignaciones: vuelo.assignments.filter(a => a.privateReservationId === r.reservationId)
  }));
  const { ocupados, capacidad, lugaresAsignados, naves: cantidadNaves, faltan: faltanDelCupo } = cupo ?? cupoDeRecorrida([vuelo]);
  // Si la combi tiene un chofer que ya no está activo, se sigue mostrando para no borrarlo sin querer.
  const choferesCon = (actual: Chofer | null) =>
    actual && !choferes.some((chofer) => chofer.id === actual.id)
      ? [{ id: actual.id, label: `${nombreDeChofer(actual)} (inactivo)`, email: actual.email }, ...choferes]
      : choferes;
  const volver = fleetReturn ? <><input type="hidden" name="volver" value="tablero" /><input type="hidden" name="fleetReturn" value={fleetReturn} /></> : volverAOrden
    ? <input type="hidden" name={ORDER_RETURN_FIELD} value={volverAOrden} />
    : paso ? <input type="hidden" name={NAVES_STEP_FIELD} value={vuelo.id} /> : null;
  const vuelos = [vuelo.number, ...recorrida].join(" + ");
  // El tramo del vuelo (recorrida o reparto) y quién está en otro servicio en ese tramo. Los vuelos
  // de la misma recorrida no cuentan como cruce: el chofer y la nave hacen toda la vuelta. Las OTRAS
  // combis de este vuelo sí cuentan — si ya están acá, no están libres (#439).
  const ventana = airportServiceWindow({ ...vuelo, status: vuelo.status ?? undefined });
  const propios = vuelo.assignments
    .filter((asignacion) => asignacion.flightId !== vuelo.id)
    .map((asignacion) => (asignacion.privateReservationId ? `privada:${asignacion.id}` : `vuelo:${asignacion.flightId}:${asignacion.id}`));
  const tramo = { desde: ventana.startsAt, hasta: ventana.endsAt };
  const ocupacionNaves = ocupacionEnVentana(ocupacion, "nave", tramo, propios);
  const ocupacionChoferes = ocupacionEnVentana(ocupacion, "chofer", tramo, propios);
  const faltan = faltanDelCupo ?? Math.max(0, ocupados - capacidad);

  function estado(a?: Vuelo["assignments"][number]) {
    return a ? `${tituloDeNave(a.vehicle)} · ${a.driver ? nombreDeChofer(a.driver) : "sin chofer"}` : "Sin nave asignada";
  }
  const resumen = (asignaciones: Vuelo["assignments"]) => asignaciones.length ? asignaciones.map(estado).join(" / ") : estado();
  const resumenPublico = resumen(compartidas);
  const refuerzo = recorrida.length > 0 && faltan > 0;
  const detalleCupo = `${ocupados} ${ocupados === 1 ? "pasajero" : "pasajeros"} · ${cantidadNaves ? `${lugaresAsignados} lugares en las combis asignadas` : "sin combi asignada"}`;
  const detalleFaltantes = faltan === 1 ? "falta 1 lugar" : `faltan ${faltan} lugares`;
  const resumenCupo = faltan ? `${detalleCupo} · ${detalleFaltantes}` : detalleCupo;
  const selectorPublico = (
    <>
      {compartidas.length ? (
        <div className="aero-combi-asignadas">
          <strong>Ahora</strong>
          {compartidas.map((a) => (
            <div key={a.id} className="aero-combi-asignada">
              <span>
                <strong>{tituloDeNave(a.vehicle)}</strong> · {butacasParaAeropuerto(a.vehicle.seats.length)} lugares · {a.driver ? `chofer ${nombreDeChofer(a.driver)}` : "sin chofer"}
              </span>
              {/* El chofer de una combi ya asignada se cambia acá mismo: avisa si está ocupado en otra salida. */}
              <details className="aero-editar-nave"><summary>Cambiar chofer</summary>
                <FleetAssignmentForm action={assignVehicleAction}>
                  <input type="hidden" name="flightId" value={vuelo.id} />{volver}
                  <SelectorNaveYChofer servicio={tituloDeNave(a.vehicle)} naveActual={a.vehicle.id} choferActual={a.driver?.id} initialChofer={choferInicial}
                    naves={[{ ...a.vehicle, seats: butacasParaAeropuerto(a.vehicle.seats.length) }]} choferes={choferesCon(a.driver)}
                    ocupacionChoferes={ocupacionEnVentana(ocupacion, "chofer", tramo, [...propios, `vuelo:${a.flightId}:${a.id}`])}
                    seatsLabel="lugares para aeropuerto" boton="Guardar chofer" />
                </FleetAssignmentForm>
              </details>
              <form action={removeAssignmentAction}>
                <input type="hidden" name="id" value={a.id} />
                {volver}
                <button className="ghost-button" type="submit">Quitar</button>
              </form>
            </div>
          ))}
        </div>
      ) : null}
      {compartidas.length > 0 && <h4>Agregar nave pública</h4>}
      <FleetAssignmentForm action={assignVehicleAction}>
        <input type="hidden" name="flightId" value={vuelo.id} />
        {volver}
        {/* El mismo selector que Servicio público y Naves en vivo: libre u ocupada a la hora del vuelo. */}
        <SelectorNaveYChofer
          servicio={gruposPrivados.length ? `traslado público del ${vuelos}` : `vuelo ${vuelos}`}
          naves={naves.filter((nave) => !vuelo.assignments.some((a) => a.vehicle.id === nave.id))}
          choferes={choferes}
          initialChofer={nuevaVuelta ? choferInicial : undefined} initialNave={naveInicial}
          ocupacionNaves={ocupacionNaves}
          ocupacionChoferes={ocupacionChoferes}
          lugaresQueFaltan={faltan || null}
          seatsLabel="lugares para aeropuerto"
          boton={compartidas.length ? "Sumar nave" : "Asignar"}
        />
      </FleetAssignmentForm>
    </>
  );

  const fields = <>
      {paso ? (
        <p className="muted">
          Las naves que ya tenían los vuelos aparecen abajo: cambiales el chofer o quitá las que sobran, y sumá las que
          falten. Cuando esté, tocá «Listo».
        </p>
      ) : null}
      {vuelo.pickupGroupId && !paso ? (
        <p className="muted">
          Este vuelo va en una recorrida con otros: la nave y el chofer del traslado público se asignan a <strong>todos los vuelos de la
          recorrida</strong>. Si sale con más de una, la orden de servicio reparte a los pasajeros de todos los vuelos
          entre las naves, por zona, para que cada una haga el recorrido más corto. Para manejarlos por separado, usá
          «Separar» en el vuelo.
        </p>
      ) : null}
      {gruposPrivados.map(({ detalle, asignaciones }) => {
        const etiqueta = `Privada · ${detalle.reservation.shortCode}`;
        const lugares = asignaciones.reduce((total, a) => total + butacasParaAeropuerto(a.vehicle.seats.length), 0);
        const pendientes = Math.max(0, detalle.reservation.passengerCount - lugares);
        function selector(asignacion?: Vuelo["assignments"][number]) {
          const excluir = asignacion ? [`privada:${asignacion.id}`] : [];
          const disponibles = naves.filter(n => n.id === asignacion?.vehicleId ||
            ((n.seats ?? 0) > 0 && !vuelo.assignments.some(a => a.vehicleId === n.id)));
          return <FleetAssignmentForm action={assignVehicleAction}>
            <input type="hidden" name="flightId" value={vuelo.id} />
            <input type="hidden" name="privateReservationId" value={detalle.reservationId} />
            <input type="hidden" name="assignmentId" value={asignacion?.id ?? ""} />
            <input type="hidden" name="previousVehicleId" value={asignacion?.vehicleId ?? ""} />
            <input type="hidden" name="previousDriverId" value={asignacion?.driverId ?? ""} />
            {volver}
            <SelectorNaveYChofer servicio={asignacion ? `${etiqueta} · ${tituloDeNave(asignacion.vehicle)}` : etiqueta}
              naves={disponibles} choferes={choferesCon(asignacion?.driver ?? null)}
              initialChofer={nuevaVuelta ? choferInicial : undefined}
              initialNave={disponibles.some(n => n.id === naveInicial) ? naveInicial : undefined}
              naveActual={asignacion?.vehicleId} choferActual={asignacion?.driverId ?? ""}
              ocupacionNaves={ocupacionEnVentana(ocupacion, "nave", tramo, excluir)}
              ocupacionChoferes={ocupacionEnVentana(ocupacion, "chofer", tramo, excluir)}
              seatsLabel="lugares para aeropuerto" boton={asignacion ? "Guardar cambios" : "Agregar nave privada"} />
          </FleetAssignmentForm>;
        }
        return <details open={privateId ? true : undefined} key={detalle.id} className="aero-tipo-traslado">
          <summary><strong>{etiqueta}</strong><span>{resumen(asignaciones)} · {detalle.reservation.passengerCount} pax</span></summary>
          {pendientes > 0 && <p>Falta asignar lugar para {pendientes} {pendientes === 1 ? "pasajero" : "pasajeros"}.</p>}
          {asignaciones.map(a => <details className="aero-editar-nave" key={a.id}>
            <summary>Editar {estado(a)}</summary>
            {selector(a)}
            <form action={removeAssignmentAction}>
              <input type="hidden" name="id" value={a.id} />{volver}
              <button className="ghost-button" type="submit">Quitar nave privada</button>
            </form>
          </details>)}
          <h4>Agregar nave privada</h4>
          {selector()}
        </details>;
      })}
      {privateId ? null : gruposPrivados.length ? <section className="aero-tipo-traslado" aria-label="Traslado público">
        <h3>Traslado público</h3><p>{refuerzo ? resumenCupo : `${resumenPublico} · ${ocupados} pax`}</p>
        {selectorPublico}
      </section> : selectorPublico}
      {paso ? (
        <div className="form-actions">
          <a className="button" href={paso.listoHref}>Listo</a>
        </div>
      ) : null}
  </>;
  if (fieldsOnly) return fields;
  return (
    <RowModal
      key={`combi-${vuelo.id}-${resetKey}-${vuelo.assignments.map(a => a.id + a.vehicleId + (a.driverId ?? "")).join("/")}`}
      trigger={gruposPrivados.length ? <>
        <span><strong>Pública</strong> · {refuerzo ? "Asignar refuerzo" : resumenPublico}</span>
        {gruposPrivados.map(({ detalle, asignaciones }) => <span key={detalle.id}>
          <strong>Privada{gruposPrivados.length > 1 ? ` · ${detalle.reservation.shortCode}` : ""}</strong> · {resumen(asignaciones)}
        </span>)}
      </> : trigger}
      triggerLabel={gruposPrivados.length ? [
        refuerzo ? triggerLabel : `Asignar naves y choferes del ${vuelo.number}`, `Pública · ${resumenPublico}`,
        ...gruposPrivados.map(({ detalle, asignaciones }) => `Privada ${detalle.reservation.shortCode} · ${resumen(asignaciones)}`)
      ].join(". ") : triggerLabel}
      triggerClassName={gruposPrivados.length ? `${triggerClassName} aero-flota-mixta` : triggerClassName}
      modalClassName="asignar-flota-modal aero-combi-modal"
      defaultOpen={Boolean(paso)}
      eyebrow={paso ? "Paso 2 de 2 · Naves y choferes" : `${vuelo.direction === "ARRIVAL" ? "Arribo" : "Partida"} ${horarioVisibleDelVuelo(vuelo, { indicarEstimada: true })}`}
      title={recorrida.length ? `Combis de la recorrida ${vuelos}` : gruposPrivados.length ? `Naves y choferes del ${vuelo.number}` : `Combi del ${vuelo.number}`}
      subtitle={gruposPrivados.length ? undefined : resumenCupo}
    >
      {fields}
    </RowModal>
  );
}
