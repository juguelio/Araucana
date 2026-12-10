"use client";

import { useState } from "react";
import ExcelJS from "exceljs";
import { airportLegQuote } from "@/lib/airport/leg-quote";
import { airportPickupZoneOf } from "@/lib/airport/pickup-zone";
import { suggestLocalPlaces } from "@/lib/airport/local-place-catalogue";
import type { OfflineCommand } from "@/lib/admin-offline/contracts";
import { proofNumber } from "@/lib/admin-offline/contracts";
import type { DeviceOperation } from "@/lib/admin-offline/device";
import type { OfflineSnapshot } from "@/lib/admin-offline/snapshot";
import { AddFlight, EditFlight, flightsWithLocalCopies, GroupFlights } from "./vuelos-form";
import { TemporalField } from "@/components/temporal/temporal-field";
import { asAmount, asCurrency, BookingDay, CrewFields, FareFields, Field, money, PassengerFields,
  read, readFares, readPassenger, Submit, time, useSubmit, type OnSaved, type Save } from "./formularios";

type Flight = OfflineSnapshot["flights"][number];
type Point = [number, number];
type Stop = { address: string; point?: Point };

function FlightPicker({ prefix, snapshot, direction, setDirection }: {
  prefix: string; snapshot: OfflineSnapshot; direction?: string; setDirection: (direction: string) => void
}) {
  const [day, setDay] = useState(snapshot.today);
  const [id, setId] = useState("");
  const options = snapshot.flights.filter(flight => flight.day === day && flight.bookable &&
    (!direction || flight.direction === direction) && Date.parse(flight.pickupAt ?? flight.estimatedAt ?? flight.scheduledAt) > Date.now());
  return <div className="local-grid">
    <BookingDay label="Fecha de vuelo" snapshot={snapshot} day={day} setDay={value => { setDay(value); setId(""); setDirection(""); }} />
    <Field label="Vuelo"><select name={`${prefix}flightId`} required value={id} onChange={event => {
      const id = event.currentTarget.value;
      setId(id);
      setDirection(options.find(flight => flight.id === id)?.direction ?? "");
    }}>
      <option value="">Elegí el vuelo</option>
      {options.map(flight => <option key={flight.id} value={flight.id}>
        {flight.number} · {flight.direction === "ARRIVAL" ? "Arribo" : "Partida"} · {time(flight.estimatedAt ?? flight.scheduledAt)}
      </option>)}
    </select></Field>
  </div>;
}

function AddressPicker({ stop, setStop, snapshot }: { stop: Stop; setStop: (stop: Stop) => void; snapshot: OfflineSnapshot }) {
  const suggestions = stop.point ? [] : suggestLocalPlaces(stop.address).filter(item => !item.approximate).slice(0, 4);
  return <div className="local-address">
    <Field label="Dirección de retiro o destino">
      <input value={stop.address} maxLength={200} onChange={event => setStop({ address: event.currentTarget.value })} required />
    </Field>
    {suggestions.map((item, index) => <button key={item.label + index} type="button" className="ghost-button"
      onClick={() => setStop({ address: item.label, point: item.point ?? undefined })}>{item.label}</button>)}
    {snapshot.office.enabled && snapshot.office.point && <button type="button" className="ghost-button"
      onClick={() => setStop({ address: snapshot.office.address, point: snapshot.office.point ?? undefined })}>Usar la oficina</button>}
    {stop.address && <small>{stop.point ? "Punto ubicado" : "Punto por verificar al reconectar"}</small>}
  </div>;
}

function AirportForm({ snapshot, save, onSaved }: { snapshot: OfflineSnapshot; save: Save; onSaved: OnSaved }) {
  const state = useSubmit(save, onSaved);
  const [count, setCount] = useState(1);
  const [roundTrip, setRoundTrip] = useState(false);
  const [privateTrip, setPrivateTrip] = useState(false);
  const [firstDirection, setDirection] = useState("");
  const [firstStop, setFirstStop] = useState<Stop>({ address: "" });
  const [returnStop, setReturnStop] = useState<Stop>({ address: "" });

  function readLeg(data: FormData, prefix: string, stop: Stop, people: ReturnType<typeof readFares>, sportsLuggageCount: number) {
    const flight = snapshot.flights.find(item => item.id === read(data, prefix + "flightId"));
    if (!flight) throw new Error("Elegí un vuelo guardado.");
    const tariff = snapshot.airportFares.find(item => item.specialType === flight.direction);
    if (!tariff) throw new Error("Este equipo todavía no tiene preparada la tarifa del vuelo.");
    if (!stop.address.trim()) throw new Error("Ingresá la dirección de retiro o destino.");
    const point = stop.point;
    const covered = !point || privateTrip || !snapshot.coverage.enabled || Boolean(airportPickupZoneOf(point, snapshot.coverage));
    const pending = !point || !covered;
    const total = read(data, prefix + "total");
    if ((pending || privateTrip) && !total) throw new Error("Cargá el precio final que acordaste con el pasajero.");
    const totalCents = total ? asAmount(total) : airportLegQuote({
      priceCents: tariff.priceCents, currency: tariff.currency, point, label: stop.address
    }, { ...people, sportsLuggageCount, coverage: snapshot.coverage, extras: snapshot.extras }).totalCents;
    return {
      flightId: flight.id, currency: asCurrency(tariff.currency), totalCents, address: stop.address.trim(),
      pickupPending: pending, pickupPoint: covered ? point : undefined,
      ...(privateTrip && { privateTransfer: { stops: [{ destination: stop.address.trim(), passengers: people.passengerCount, point }] } })
    };
  }

  function build(data: FormData): OfflineCommand {
    const fares = readFares(data);
    const sportsLuggageCount = Number(read(data, "sports"));
    const legs = [readLeg(data, "first-", firstStop, fares, sportsLuggageCount)];
    if (roundTrip) {
      legs.push(readLeg(data, "return-", returnStop, fares, sportsLuggageCount));
      const [first, second] = legs.map(leg => snapshot.flights.find(item => item.id === leg.flightId)!);
      if (first.direction === second.direction || Date.parse(second.scheduledAt) <= Date.parse(first.scheduledAt)) {
        throw new Error("La vuelta tiene que ser posterior a la ida y en el otro sentido.");
      }
    }
    return { kind: "airport", sportsLuggageCount, passenger: readPassenger(data), ...fares, legs };
  }

  return <form className="local-card" onSubmit={event => void state.submit(event, build)}>
    <h2>Confirmar traslado de Aeropuerto</h2>
    <div className="local-grid">
      <Field label="Tipo de traslado"><select value={privateTrip ? "private" : "shared"}
        onChange={event => setPrivateTrip(event.currentTarget.value === "private")}>
        <option value="shared">Compartido</option><option value="private">Privado</option>
      </select></Field>
      <Field label="Tramos"><select value={roundTrip ? "both" : "one"} onChange={event => setRoundTrip(event.currentTarget.value === "both")}>
        <option value="one">Un tramo</option><option value="both">Ida y vuelta</option>
      </select></Field>
      <Field label="Bultos deportivos"><input name="sports" type="number" min="0" max="24" defaultValue="0" /></Field>
    </div>
    <FareFields count={count} onCount={value => setCount(Math.min(250, Math.max(1, value)))} />
    <fieldset><legend>Pasajero titular</legend><PassengerFields /></fieldset>
    <fieldset>
      <legend>{roundTrip ? "Ida" : "Vuelo y retiro"}</legend>
      <FlightPicker prefix="first-" snapshot={snapshot} setDirection={setDirection} />
      <AddressPicker stop={firstStop} setStop={setFirstStop} snapshot={snapshot} />
      <Field label="Precio final acordado"><input name="first-total" inputMode="decimal" required={privateTrip || !firstStop.point}
        placeholder="Usar tarifa guardada para puntos ubicados" /></Field>
    </fieldset>
    {roundTrip && <fieldset>
      <legend>Vuelta</legend>
      <FlightPicker key={firstDirection} prefix="return-" snapshot={snapshot}
        direction={firstDirection ? firstDirection === "ARRIVAL" ? "DEPARTURE" : "ARRIVAL" : undefined} setDirection={() => {}} />
      <AddressPicker stop={returnStop} setStop={setReturnStop} snapshot={snapshot} />
      <Field label="Precio final acordado de la vuelta"><input name="return-total" inputMode="decimal" required={privateTrip || !returnStop.point} /></Field>
    </fieldset>}
    <Submit state={state}>Confirmar y guardar traslado</Submit>
  </form>;
}

export function CapacityNotices({ snapshot, save, service = "airport" }: { snapshot: OfflineSnapshot; save: Save; service?: "airport" | "regular" }) {
  const alerts = snapshot.alerts.filter(item => service === "airport" ? item.flightId : item.scheduleId);
  if (!alerts.length) return null;
  return <section className="local-card local-notices" aria-label="Refuerzos de capacidad">
    <h2>Pasajeros por ubicar</h2>
    {alerts.map(alert => <details key={alert.key} className="local-record">
      <summary>{alert.label} · {alert.day} · {alert.missing} por ubicar</summary>
      {(alert.flightId || snapshot.actor.admin) && <AddVehicle snapshot={snapshot} item={alert} save={save} />}
    </details>)}
  </section>;
}

type AddVehicleTarget = Pick<OfflineSnapshot["alerts"][number], "flightId" | "version" | "privateReservationId" | "scheduleId">;

function AddVehicle({ snapshot, item, save, fromAlert = true }: {
  snapshot: OfflineSnapshot; item: AddVehicleTarget; save: Save; fromAlert?: boolean
}) {
  const state = useSubmit(save);
  return <form onSubmit={event => void state.submit(event, data => {
    const selected = { version: item.version!, vehicleId: read(data, "vehicleId"), driverId: read(data, "driverId") || null };
    return item.flightId
      ? { kind: "airport-add-vehicle", ...selected, flightId: item.flightId, privateReservationId: item.privateReservationId }
      : { kind: "regular-add-vehicle", ...selected, scheduleId: item.scheduleId! };
  })}>
    <CrewFields snapshot={snapshot} />
    <Submit state={state}>{fromAlert ? "Sumar nave desde el aviso" : "Guardar nave"}</Submit>
  </form>;
}

function VerifyPickup({ snapshot, reservation, save }: { snapshot: OfflineSnapshot; reservation: OfflineSnapshot["reservations"][number]; save: Save }) {
  const [stop, setStop] = useState<Stop>({ address: reservation.airport?.pickupAddress ?? "" });
  const state = useSubmit(save);
  return <details className="local-record">
    <summary>{reservation.name} · {reservation.code} · Retiro por verificar</summary>
    <form onSubmit={event => void state.submit(event, () => {
      if (!stop.point || !reservation.airport) throw new Error("Elegí una dirección ubicada en el catálogo o coordiná el retiro con la oficina.");
      return { kind: "airport-pickup", reservationId: reservation.id, version: reservation.airport.updatedAt, address: stop.address, point: stop.point };
    })}>
      <p>Precio acordado {money(reservation.amountCents, reservation.currency)}</p>
      <AddressPicker stop={stop} setStop={setStop} snapshot={snapshot} />
      <Submit state={state}>Verificar retiro</Submit>
      <a href="/admin/reservas">Ver el mapa en Reservas al reconectar</a>
    </form>
  </details>;
}

function OrderPassenger({ snapshot, reservation, save }: {
  snapshot: OfflineSnapshot; reservation: OfflineSnapshot["reservations"][number]; save: Save
}) {
  const state = useSubmit(save);
  const airport = reservation.airport;
  const flight = snapshot.airportFleet.find(item => item.id === airport?.flightId);
  if (!airport || !flight) return null;
  const fleet = snapshot.airportFleet.filter(item =>
    item.id === flight.id || (flight.pickupGroupId && item.pickupGroupId === flight.pickupGroupId && item.direction === flight.direction))
    .flatMap(item => item.units.filter(unit => unit.privateReservationId === (airport.isPrivate ? reservation.id : null)));
  return <details className="local-record">
    <summary>{reservation.name} · {reservation.size} pax · {reservation.code}</summary>
    <form onSubmit={event => void state.submit(event, data => ({
      kind: "airport-order-passenger", reservationId: reservation.id, version: airport.updatedAt,
      assignmentId: read(data, "assignmentId") || null, position: read(data, "position") ? Number(read(data, "position")) - 1 : null
    }))}>
      <div className="local-grid">
        <Field label="Nave del pasajero"><select name="assignmentId" defaultValue={airport.assignmentId ?? ""}>
          <option value="">Reparto automático</option>
          {fleet.map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
        </select></Field>
        <Field label="Orden de retiro"><input name="position" type="number" min="1" max="10000"
          defaultValue={airport.routePosition == null ? "" : airport.routePosition + 1} /></Field>
      </div>
      <Submit state={state}>Guardar orden del pasajero</Submit>
    </form>
  </details>;
}

export type AirportRow = { flight: string; name: string; phone: string; code: string; size: number; address: string; pending: boolean; local: boolean };

function airportRows(snapshot: OfflineSnapshot, operations: DeviceOperation[], day: string, flights: Flight[]) {
  const ids = new Set<string>();
  const rows: AirportRow[] = [];
  for (const row of snapshot.reservations) {
    if (row.day !== day || !row.airport) continue;
    ids.add(row.id);
    rows.push({ flight: row.airport.flightNumber, code: row.code, name: row.name, phone: row.phone, size: row.size,
      address: row.airport.pickupAddress ?? "", pending: row.airport.offlinePickupPending, local: false });
  }
  for (const { operation, result, state } of operations) {
    const command = operation.command;
    if (command.kind !== "airport" || state === "resolved") continue;
    command.legs.forEach((leg, index) => {
      const flight = flights.find(item => item.id === leg.flightId);
      const synced = result?.records?.[index];
      if (!flight || (synced && ids.has(synced.id))) return;
      rows.push({ flight: flight.number, code: synced?.shortCode ?? proofNumber(operation.id, command.legs.length > 1 ? index : undefined),
        name: `${command.passenger.firstName} ${command.passenger.lastName}`, phone: command.passenger.phone,
        size: command.passengerCount, address: leg.address, pending: leg.pickupPending, local: !synced });
    });
  }
  return rows;
}

async function exportAirport(rows: AirportRow[], day: string) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Aeropuerto");
  sheet.columns = [
    { header: "Vuelo", key: "flight", width: 14 }, { header: "Pasajero", key: "name", width: 30 },
    { header: "Personas", key: "size", width: 12 }, { header: "Teléfono", key: "phone", width: 20 },
    { header: "Retiro o destino", key: "address", width: 42 }, { header: "Retiro", key: "pickup", width: 20 },
    { header: "Código", key: "code", width: 42 }, { header: "Registro", key: "status", width: 22 }
  ];
  sheet.addRows(rows.map(row => ({ ...row, pickup: row.pending ? "Por verificar" : "Ubicado",
    status: row.local ? "Guardado en este equipo" : "Sincronizado" })));
  sheet.getRow(1).font = { bold: true };
  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer() as ArrayBuffer);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `aeropuerto-${day}.xlsx`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AirportPanel({ snapshot, operations, save, onSaved, print }: {
  snapshot: OfflineSnapshot; operations: DeviceOperation[]; save: Save; onSaved: OnSaved;
  print: (rows: AirportRow[], day: string, mode: "order" | "signs") => void;
}) {
  const [day, setDay] = useState(snapshot.today);
  const [feedback, setFeedback] = useState("");
  const working = { ...snapshot, flights: flightsWithLocalCopies(snapshot, operations) };
  const flights = working.flights.filter(flight => flight.day === day);
  const rows = airportRows(snapshot, operations, day, flights);
  return <>
    <CapacityNotices snapshot={snapshot} save={save} />
    <AirportForm snapshot={working} save={save} onSaved={onSaved} />
    <section className="local-card">
      <h2>Vuelos y órdenes</h2>
      <TemporalField kind="date" label="Día operativo" value={day} min={snapshot.today} max={snapshot.readyThrough} onValueChange={setDay} />
      <AddFlight day={day} save={save} />
      <GroupFlights day={day} flights={flights} save={save} />
      <div className="local-actions">
        <button type="button" className="ghost-button" onClick={() => print(rows, day, "order")}>Imprimir orden</button>
        <button type="button" className="ghost-button" onClick={() => print(rows, day, "signs")}>Imprimir carteles</button>
        <button type="button" className="ghost-button" onClick={() => {
          setFeedback("");
          void exportAirport(rows, day).catch(() => setFeedback("El archivo Excel todavía no está preparado en este equipo."));
        }}>Descargar Excel</button>
        <a className="ghost-button" href={`/admin/aeropuerto/orden-de-servicio/ver?date=${day}`}>Compartir orden al reconectar</a>
      </div>
      {feedback && <p className="local-error" role="alert">{feedback}</p>}
      <div className="local-list">
        {flights.map(flight => <details key={flight.id} className="local-record">
          <summary>{time(flight.estimatedAt ?? flight.scheduledAt)} · {flight.number} · {flight.direction === "ARRIVAL" ? "Arribo" : "Partida"}</summary>
          <EditFlight key={flight.version} flight={flight} save={save} />
          {flight.version && !["CANCELLED", "DIVERTED"].includes(flight.status) && <details className="local-record">
            <summary>Sumar nave al vuelo</summary>
            <AddVehicle snapshot={snapshot} item={{ flightId: flight.id, version: flight.version }} save={save} fromAlert={false} />
          </details>}
          {snapshot.reservations.filter(item => item.airport?.flightId === flight.id).map(reservation =>
            <OrderPassenger key={reservation.id + reservation.airport?.updatedAt} snapshot={snapshot} reservation={reservation} save={save} />)}
          <p>Estado {flight.status}{flight.pickupAt && ` · Recorrida ${time(flight.pickupAt)}`}{flight.lastChecked && ` · Actualizado ${time(flight.lastChecked)}`}</p>
          <ul>{rows.filter(row => row.flight === flight.number).map(row =>
            <li key={row.code}>{row.name} · {row.size} pax · {row.address || "Sin punto de retiro"}{row.pending ? " · Retiro por verificar" : ""}</li>)}</ul>
        </details>)}
        {!flights.length && <p>La copia de ese día no tiene vuelos.</p>}
      </div>
    </section>
    {snapshot.reservations.some(row => row.airport?.offlinePickupPending) && <section className="local-card">
      <h2>Retiro por verificar</h2>
      {snapshot.reservations.filter(row => row.airport?.offlinePickupPending).map(row =>
        <VerifyPickup key={row.id} snapshot={snapshot} reservation={row} save={save} />)}
    </section>}
  </>;
}
