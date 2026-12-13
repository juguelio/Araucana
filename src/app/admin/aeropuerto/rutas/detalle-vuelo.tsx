import Link from "next/link";
import type { Flight } from "@prisma/client";
import { AirlineBadge } from "@/components/airline-badge";
import { loadServiceCrew } from "@/components/asignar-flota/load-service";
import { TemporalField } from "@/components/temporal/temporal-field";
import { airlineName, flightAirlineCode } from "@/lib/airport/airlines";
import { aeropuertoLabel, extremoDelVuelo } from "@/lib/airport/airports";
import { airportLocalDay, flightEvidenceWarning, flightSourceLabel } from "@/lib/airport/data-quality";
import { corrioElHorario, horaEfectivaDelVuelo, horarioVisibleDelVuelo } from "@/lib/airport/effective-time";
import { hojaDelChoferHref } from "@/lib/airport/flight-selection";
import { statusLabel } from "@/lib/airport/flights";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { airportPickupDateTime, airportPickupStart } from "@/lib/airport/pickup-start";
import { privateStopsSchema } from "@/lib/airport/private-transfer";
import { cupoDeRecorrida, pasajerosOcupados } from "@/lib/airport/recorrida-capacity";
import { paymentLabel } from "@/lib/airport/service-order";
import { prisma } from "@/lib/db/prisma";
import { dayRange } from "@/lib/operations/day-board";
import { localInput } from "@/lib/special-trips/data";
import { saveArrivalGroupAction, savePickupStartAction, updateFlightAction } from "../actions";
import { CombiDelVueloModal, combisDelVuelo, INCLUDE_COMBIS_DEL_VUELO, vueloDeLaRecorrida } from "../combi-modal";
import { ReservarVuelo } from "../reservar-vuelo";
import { FlightEditFields } from "../flight-edit-fields";
import { EditarPartidaModal } from "./editar-partida-modal";

async function Coordinacion({ flight, date, porChofer }: { flight: Flight; date: string; porChofer: boolean }) {
  const { from, to } = dayRange(date);
  const departure = flight.direction === "DEPARTURE";
  const start = airportPickupStart(flight);
  const options = await prisma.flight.findMany({
    where: { direction: flight.direction, scheduledAt: { gte: from, lt: to },
      status: { notIn: ["CANCELLED", "DIVERTED"] }, source: { notIn: ["ESTIMADO", "RETIRADO"] },
      number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] } },
    orderBy: { scheduledAt: "asc" }
  });
  if (!departure && options.length < 2 && !flight.pickupGroupId) return <p>No hay otros arribos activos para juntar ese día.</p>;
  return <form id="coordinar-recorrida" className="airport-coordinate" action={departure ? savePickupStartAction : saveArrivalGroupAction}>
    <input type="hidden" name="date" value={date} />
    <input type="hidden" name="origen" value={flight.id} />
    {porChofer && <input type="hidden" name="agrupar" value="chofer" />}
    <input type="hidden" name="volver" value="mes-aeropuerto" />
    <fieldset>
      <legend>{departure ? "Partidas de la misma recorrida" : "Juntar arribos en una recorrida"}</legend>
      {options.map(option => {
        const pickup = airportPickupStart(option);
        return <label key={option.id}>
          <input type="checkbox" name="flightId" value={option.id}
            defaultChecked={option.id === flight.id || Boolean(flight.pickupGroupId && flight.pickupGroupId === option.pickupGroupId)} />
          <span><strong>{option.number}</strong> · {horarioVisibleDelVuelo(option)} · {aeropuertoLabel(extremoDelVuelo(option))}
            {pickup && <small>Recorrida {airportPickupDateTime.format(pickup)} · {option.pickupStartOverrideAt ? "manual" : "estimada"}</small>}
          </span>
        </label>;
      })}
    </fieldset>
    {start && <TemporalField label="Hora en que los busca" kind="datetime-local" name="pickupStart" defaultValue={localInput(start)}
      min={localInput(new Date(+from - 86400000))} />}
    <div className="form-actions">
      <button className="button" type="submit" name="operation" value={departure ? "save" : "join"}>Siguiente: naves y choferes</button>
      {departure ? <button className="ghost-button" type="submit" name="operation" value="reset">Restaurar horario inicial</button>
        : flight.pickupGroupId && <button className="ghost-button" type="submit" name="operation" value="split">Separar arribos</button>}
    </div>
  </form>;
}

async function Naves({ id, returnTo }: { id: string; returnTo: string }) {
  const result = await loadServiceCrew("AEROPUERTO", id, returnTo);
  return result.type === "airport" ? <div className="aero-combi-modal">
    <div className="reservas-modal-body"><CombiDelVueloModal {...result.props} /></div>
  </div> : <p role="alert">El vuelo ya no está disponible.</p>;
}

const states: Record<string, string> = {
  CONFIRMED: "Confirmada", CANCELLED: "Cancelada", PENDING_PAYMENT: "Pago pendiente", DOCUMENTATION_PENDING: "Documentación pendiente"
};

export async function DetalleVuelo({ id, mes, panel, notice, connection, porChofer = false }: {
  id: string; mes: string; panel?: string; notice?: string; connection?: string; porChofer?: boolean;
}) {
  const flight = await prisma.flight.findUnique({
    where: { id },
    include: {
      ...INCLUDE_COMBIS_DEL_VUELO,
      reservations: { orderBy: { createdAt: "asc" }, include: { reservation: { select: {
        code: true, shortCode: true, passengerCount: true, status: true, totalCents: true, currency: true, referredBy: true,
        passenger: { select: { firstName: true, lastName: true, phone: true } },
        payment: { select: { status: true, amountCents: true, currency: true } }
      } } } }
    }
  });
  if (!flight || airportLocalDay(flight.scheduledAt).slice(0, 7) !== mes) return <p role="status">El vuelo ya no figura en este mes.</p>;
  const date = airportLocalDay(flight.scheduledAt);
  const peers = flight.pickupGroupId ? await prisma.flight.findMany({
    where: { pickupGroupId: flight.pickupGroupId, id: { not: id }, direction: flight.direction }, include: INCLUDE_COMBIS_DEL_VUELO
  }) : [];
  const crew = vueloDeLaRecorrida(flight, peers);
  const capacity = cupoDeRecorrida([flight, ...peers]);
  const active = flight.reservations.filter(r => r.reservation.status !== "CANCELLED");
  const pax = pasajerosOcupados(active.map(r => r.reservation));
  const privateCount = active.filter(r => r.isPrivate).length;
  const airline = flightAirlineCode(flight);
  const departure = flight.direction === "DEPARTURE";
  const warning = flightEvidenceWarning(flight, new Date());
  const start = warning && !flight.pickupStartOverrideAt ? null : airportPickupStart(flight);
  const pickupLabel = start && `Inicio de recorrida ${airportPickupDateTime.format(start)} · ${flight.pickupStartOverrideAt ? "manual" : "estimado"}`;
  const operational = !["CANCELLED", "DIVERTED"].includes(flight.status);
  const tabs = [
    ["reservas", `Reservas (${active.length})`],
    ...(operational && (!departure || start) ? [["coordinar", departure ? "Coordinar recorrida" : "Juntar arribos"]] : []),
    ...(operational ? [["naves", "Naves y choferes"]] : []),
    ["editar", "Editar vuelo"]
  ];
  const current = tabs.find(([key]) => key === panel)?.[0] ?? "reservas";
  const grupo = porChofer ? "&agrupar=chofer" : "";
  const href = (panel: string) => "/admin/aeropuerto/rutas?" + new URLSearchParams({ mes, editar: id, panel }) + grupo;
  return <EditarPartidaModal flightId={id} closeHref={`/admin/aeropuerto/rutas?mes=${mes}${porChofer ? "&date=" + date + grupo : ""}`} number={flight.number}>
    <div className="airport-month-flight-heading">
      <AirlineBadge code={airline} /><strong>{airlineName(airline) ?? "Aerolínea sin identificar"}</strong>
      <span className="airport-direction-badge" data-direction={flight.direction}>{departure ? "OUT · Salida" : "IN · Llegada"}</span>
      <span className="airport-flight-status">
        <strong>{statusLabel(flight.status)}</strong>
        <ReservarVuelo flight={flight} />
      </span>
    </div>
    <div className="airport-flight-summary">
      <strong>{aeropuertoLabel(extremoDelVuelo(flight))} · Programado {localInput(flight.scheduledAt).replace("T", " ")}</strong>
      {corrioElHorario(flight) && <p>Horario estimado {localInput(horaEfectivaDelVuelo(flight)).replace("T", " ")}</p>}
      {flight.actualAt && <p>Horario real {localInput(flight.actualAt).replace("T", " ")}</p>}
      {flight.notes && <p>Observaciones · {flight.notes}</p>}
      <p>{flightSourceLabel(flight.source)}{flight.lastCheckedAt && " · Última consulta " + localInput(flight.lastCheckedAt).replace("T", " ")}</p>
      {warning && <p role="alert">{warning}</p>}
      {connection && <p>Conexión sugerida con {connection}</p>}
      {pickupLabel && (operational ? (
        <Link className="airport-pickup-start" href={href("coordinar") + "#coordinar-recorrida"} replace prefetch={false}
          title="Coordinar recorrida con otro vuelo o cambiar el horario">
          {pickupLabel}
        </Link>
      ) : <strong className="airport-pickup-start">{pickupLabel}</strong>)}
      {peers.length > 0 && <p>Recorrida compartida con {peers.map(p => p.number).join(", ")}</p>}
      <strong>{pax} {pax === 1 ? "pasajero" : "pasajeros"} en este vuelo · {privateCount} {privateCount === 1 ? "reserva privada" : "reservas privadas"}</strong>
      <p>{combisDelVuelo(crew) || "Sin nave asignada"}</p>
      {capacity.naves > 0 && <p>Traslado compartido · {capacity.ocupados} de {capacity.capacidad} lugares ocupados
        {capacity.faltan > 0 && <strong className="airport-month-alert"> · Faltan {capacity.faltan} lugares</strong>}</p>}
    </div>
    <div className="form-actions">
      <a className="button" href={hojaDelChoferHref(date, [id])} target="_blank" rel="noreferrer">Hoja del chofer ↗</a>
      <Link className="ghost-button" prefetch={false} href={`/admin/aeropuerto?date=${date}${grupo}#vuelo-${id}`}>Ver en Día</Link>
    </div>
    <nav className="flights-filters airport-flight-tabs" aria-label="Administrar vuelo">
      {tabs.map(([key, name]) => <Link key={key} href={href(key)} replace scroll={false} prefetch={false}
        data-active={key === current} aria-current={key === current ? "page" : undefined}>{name}</Link>)}
    </nav>
    {notice && <p role="status" className="admin-notice">{notice}</p>}
    {current === "reservas" && <div className="airport-bookings">
      {!flight.reservations.length && <p>Todavía no hay reservas para este vuelo.</p>}
      {flight.reservations.map(detail => {
        const r = detail.reservation;
        const person = r.passenger;
        const stops = detail.isPrivate ? privateStopsSchema.safeParse(detail.privateStops).data : null;
        const address = stops?.map(s => s.destination + " (" + s.passengers + ")").join(" → ") ||
          [detail.pickupName, detail.pickupAddress].filter(Boolean).join(" · ");
        const assigned = crew.assignments.filter(a => detail.isPrivate
          ? a.privateReservationId === detail.reservationId : a.id === detail.assignmentId);
        const url = "/admin/reservas/" + encodeURIComponent(r.code);
        return <article key={detail.id}>
          <div><Link href={url} prefetch={false}>{r.shortCode} · {person.firstName} {person.lastName}</Link>
            <strong>{r.passengerCount} pax · {detail.isPrivate ? "Privada" : "Compartida"}</strong></div>
          <p>{states[r.status] ?? r.status}{r.status !== "CANCELLED" && " · " + paymentLabel(r.payment?.status ?? null, r.totalCents, r.currency, r.referredBy, r.payment)}</p>
          <p>{departure ? "Retiro" : "Destino"} · {address || "Sin dirección"}{detail.offlinePickupPending && " · Por verificar"}</p>
          {assigned.length > 0 && <p>Nave · {assigned.map(a => a.vehicle.name).join(", ")}</p>}
          {detail.pickupNotes && <p>{detail.pickupNotes}</p>}
          {detail.sportsLuggageCount > 0 && <p>Equipaje deportivo · {detail.sportsLuggageCount} bultos</p>}
          <div>{person.phone && <a href={"tel:" + person.phone.replace(/[^+\d]/g, "")}>{person.phone}</a>}
            {r.status !== "CANCELLED" && <Link href={url + "/editar"} prefetch={false}>Editar reserva</Link>}</div>
        </article>;
      })}
    </div>}
    {current === "coordinar" && <Coordinacion porChofer={porChofer} flight={flight} date={date} />}
    {current === "naves" && <Naves id={id} returnTo={href("naves")} />}
    {current === "editar" && <>
      <form id="airport-edit-form" action={updateFlightAction} key={flight.updatedAt.toISOString()} className="admin-form-grid">
        <input type="hidden" name="origen" value="modal-calendario" />
        {porChofer && <input type="hidden" name="agrupar" value="chofer" />}
        <input type="hidden" name="mes" value={mes} />
        <FlightEditFields flight={flight} />
        <div className="form-actions">
          <button type="submit" className="button">Guardar cambios</button>
          <Link className="ghost-button" href={href("reservas")} replace scroll={false}>Cancelar</Link>
          <Link href={`/admin/aeropuerto/${id}/editar?origen=calendario`}>Ver ficha completa</Link>
        </div>
      </form>
    </>}
  </EditarPartidaModal>;
}
