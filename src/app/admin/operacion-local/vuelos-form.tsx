"use client";

import { useState } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { FLIGHT_STATUSES } from "@/lib/airport/flights";
import { localDateKey } from "@/lib/operations/day-board";
import { localInput } from "@/lib/special-trips/data";
import type { DeviceOperation } from "@/lib/admin-offline/device";
import type { OfflineSnapshot } from "@/lib/admin-offline/snapshot";
import { Field, read, Submit, time, useSubmit, type Save } from "./formularios";

type Flight = OfflineSnapshot["flights"][number];

export function flightsWithLocalCopies(snapshot: OfflineSnapshot, operations: DeviceOperation[]): Flight[] {
  const flights = new Map(snapshot.flights.map(flight => [flight.id, flight]));
  for (const row of operations) {
    if (row.state !== "pending" && row.state !== "synced") continue;
    const { command, id } = row.operation;
    if (command.kind === "airport-flight-new" && !flights.has(id)) {
      const date = new Date(`${command.scheduledAt}:00-03:00`);
      flights.set(id, { id, number: command.number, scheduledAt: date.toISOString(), day: localDateKey(date),
        estimatedAt: undefined, pickupAt: undefined, direction: command.direction, bookable: +date > Date.now(),
        lastChecked: undefined, status: "SCHEDULED", notes: command.notes, pickupGroupId: null, version: "" });
    }
    if (command.kind === "airport-flight-edit" && row.state === "pending") {
      const current = flights.get(command.flightId);
      if (!current) continue;
      flights.set(current.id, { ...current, status: command.status, notes: command.notes,
        estimatedAt: command.estimatedAt ? new Date(`${command.estimatedAt}:00-03:00`).toISOString() : undefined,
        bookable: current.bookable && !["CANCELLED", "DIVERTED", "LANDED"].includes(command.status) });
    }
  }
  return [...flights.values()].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

export function AddFlight({ day, save }: { day: string; save: Save }) {
  const state = useSubmit(save);
  return <details className="local-record">
    <summary>Cargar vuelo</summary>
    <form onSubmit={event => void state.submit(event, data => ({
      kind: "airport-flight-new", number: read(data, "number"), origin: read(data, "origin"),
      direction: read(data, "direction") === "DEPARTURE" ? "DEPARTURE" : "ARRIVAL",
      scheduledAt: read(data, "scheduledAt"), notes: read(data, "notes")
    }))}>
      <div className="local-grid">
        <Field label="Número o matrícula"><input name="number" minLength={2} maxLength={24} required /></Field>
        <Field label="Origen o destino"><input name="origin" maxLength={200} required /></Field>
        <Field label="Sentido"><select name="direction"><option value="ARRIVAL">Arribo</option><option value="DEPARTURE">Partida</option></select></Field>
        <TemporalField kind="datetime-local" label="Horario programado" name="scheduledAt" initialDate={day} required />
      </div>
      <Field label="Observaciones del vuelo"><textarea name="notes" rows={2} maxLength={500} /></Field>
      <Submit state={state}>Guardar vuelo</Submit>
    </form>
  </details>;
}

export function EditFlight({ flight, save }: { flight: Flight; save: Save }) {
  const state = useSubmit(save);
  if (!flight.version) return <p>Vuelo guardado en este equipo.</p>;
  return <details className="local-record">
    <summary>Cambiar estado u horario estimado</summary>
    <form onSubmit={event => void state.submit(event, data => ({
      kind: "airport-flight-edit", flightId: flight.id, version: flight.version,
      status: read(data, "status") as typeof FLIGHT_STATUSES[number]["code"],
      estimatedAt: read(data, "estimatedAt") || null, notes: read(data, "notes")
    }))}>
      <div className="local-grid">
        <Field label="Estado del vuelo"><select name="status" defaultValue={flight.status}>
          {FLIGHT_STATUSES.map(item => <option value={item.code} key={item.code}>{item.label}</option>)}
        </select></Field>
        <TemporalField kind="datetime-local" label="Horario estimado" name="estimatedAt" initialDate={flight.day}
          defaultValue={flight.estimatedAt ? localInput(new Date(flight.estimatedAt)) : ""} />
      </div>
      <Field label="Observaciones del vuelo"><textarea name="notes" rows={2} maxLength={500} defaultValue={flight.notes ?? ""} /></Field>
      <Submit state={state}>Guardar cambio de vuelo</Submit>
    </form>
  </details>;
}

export function GroupFlights({ flights, day, save }: { flights: Flight[]; day: string; save: Save }) {
  const state = useSubmit(save);
  const [direction, setDirection] = useState<"ARRIVAL" | "DEPARTURE">("DEPARTURE");
  const [combine, setCombine] = useState(true);
  const available = flights.filter(flight => flight.version && flight.direction === direction && !["CANCELLED", "DIVERTED"].includes(flight.status));
  if (!flights.length) return null;
  return <details className="local-record">
    <summary>Coordinar recorrida</summary>
    <form onSubmit={event => void state.submit(event, data => ({
      kind: "airport-group", day, direction, combine, pickupAt: read(data, "pickupAt") || null,
      flights: available.filter(flight => data.getAll("flights").includes(flight.id))
        .map(flight => ({ id: flight.id, version: flight.version }))
    }))}>
      <div className="local-grid">
        <Field label="Sentido"><select value={direction} onChange={e => setDirection(e.currentTarget.value === "ARRIVAL" ? "ARRIVAL" : "DEPARTURE")}>
          <option value="ARRIVAL">Arribos</option><option value="DEPARTURE">Partidas</option>
        </select></Field>
        <Field label="Acción"><select value={combine ? "combine" : "split"} onChange={e => setCombine(e.currentTarget.value === "combine")}>
          <option value="combine">Coordinar juntos</option><option value="split">Separar recorrida</option>
        </select></Field>
        {direction === "DEPARTURE" && combine && <TemporalField kind="datetime-local" label="Inicio de la recorrida" name="pickupAt" initialDate={day} required />}
      </div>
      <fieldset><legend>Vuelos</legend>
        {available.map(flight => <label className="local-check" key={flight.id}>
          <input type="checkbox" name="flights" value={flight.id} /> {flight.number} · {time(flight.scheduledAt)}
        </label>)}
      </fieldset>
      <Submit state={state}>Guardar recorrida</Submit>
    </form>
  </details>;
}
