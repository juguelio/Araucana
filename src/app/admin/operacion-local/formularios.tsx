"use client";

import { cloneElement, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { CurrencyField } from "@/components/currency-field";
import { parseReservationPrice } from "@/lib/booking/admin-price";
import { fareCounts } from "@/lib/booking/passenger-fares";
import { argentina, emptyLeg, timezones, type Leg } from "@/lib/special-trips/data";
import type { OfflineSnapshot } from "@/lib/admin-offline/snapshot";
import type { OfflineCommand } from "@/lib/admin-offline/contracts";
import { shiftDateKey } from "@/lib/operations/day-board";

export type Save = (command: OfflineCommand, attachment?: File) => Promise<string>;
export type OnSaved = (id: string) => void;

export const read = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

export function asCurrency(value: string): "ARS" | "USD" {
  if (value !== "ARS" && value !== "USD") throw new Error("La moneda tiene que ser ARS o USD.");
  return value;
}

export function asAmount(value: string) {
  const cents = parseReservationPrice(value);
  if (cents === null) throw new Error("Ingresá un importe válido.");
  return cents;
}

export function money(cents: number, currency: string) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency }).format(cents / 100);
}

export function time(iso: string) {
  return new Intl.DateTimeFormat("es-AR", { timeZone: argentina, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function useSubmit(save: Save, onSaved?: OnSaved) {
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [failed, setFailed] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>, build: (data: FormData) => OfflineCommand) {
    event.preventDefault();
    if (active.current) return;
    active.current = true;
    setPending(true);
    setFeedback("");
    setFailed(false);
    try {
      const data = new FormData(event.currentTarget);
      const attachment = data.get("attachment");
      const id = await save(build(data), attachment instanceof File && attachment.size ? attachment : undefined);
      setFeedback("Guardado en este equipo.");
      onSaved?.(id);
    } catch (error) {
      setFailed(true);
      setFeedback(error instanceof Error ? error.message : "No se pudo guardar.");
    } finally {
      active.current = false;
      setPending(false);
    }
  }
  return { pending, feedback, failed, submit };
}

export function Submit({ state, children }: { state: ReturnType<typeof useSubmit>; children: ReactNode }) {
  return <div className="local-actions">
    <button type="submit" className="button" disabled={state.pending}>{state.pending ? "Guardando…" : children}</button>
    {state.feedback && <span className={state.failed ? "local-error" : ""} role={state.failed ? "alert" : "status"}>{state.feedback}</span>}
  </div>;
}

export function Field({ label, children }: { label: string; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className="local-field"><label htmlFor={id}>{label}</label>{cloneElement(children, { id })}</div>;
}

export function PassengerFields({ prefix = "", contact = true }: { prefix?: string; contact?: boolean }) {
  return <div className="local-grid">
    <Field label="Nombre"><input name={`${prefix}firstName`} required minLength={2} maxLength={100} autoComplete="off" /></Field>
    <Field label="Apellido"><input name={`${prefix}lastName`} required minLength={2} maxLength={100} autoComplete="off" /></Field>
    <Field label="Documento"><select name={`${prefix}documentType`}><option value="DNI">DNI</option><option value="PASSPORT">Pasaporte</option></select></Field>
    <Field label="Número de documento"><input name={`${prefix}documentId`} maxLength={24} autoComplete="off" /></Field>
    {contact && <Field label="Teléfono"><input type="tel" name="phone" autoComplete="off" /></Field>}
    {contact && <Field label="Correo"><input type="email" name="email" autoComplete="off" /></Field>}
  </div>;
}

export function passengerIdentity(data: FormData, prefix = "") {
  return {
    firstName: read(data, `${prefix}firstName`), lastName: read(data, `${prefix}lastName`),
    documentType: read(data, `${prefix}documentType`), documentId: read(data, `${prefix}documentId`)
  };
}

export function readPassenger(data: FormData) {
  return { ...passengerIdentity(data), email: read(data, "email"), phone: read(data, "phone") };
}

export function FareFields({ count, onCount }: { count: number; onCount: (value: number) => void }) {
  return <div className="local-grid">
    <Field label="Pasajeros"><input name="passengerCount" type="number" min="1" max="250" required value={count} onChange={e => onCount(Number(e.currentTarget.value) || 1)} /></Field>
    <Field label="Media tarifa"><input name="halfFareCount" type="number" min="0" max={Math.max(0, count - 1)} required defaultValue="0" /></Field>
    <Field label="Sin cargo"><input name="freeFareCount" type="number" min="0" max={Math.max(0, count - 1)} required defaultValue="0" /></Field>
  </div>;
}

export function readFares(data: FormData) {
  const passengerCount = Number(read(data, "passengerCount"));
  const halfFareCount = Number(read(data, "halfFareCount"));
  const freeFareCount = Number(read(data, "freeFareCount"));
  if (!fareCounts(passengerCount, halfFareCount, freeFareCount).full) throw new Error("La reserva necesita al menos un pasajero de tarifa completa.");
  return { passengerCount, halfFareCount, freeFareCount };
}

export function CrewFields({ snapshot, initialVehicle, initialDriver }: { snapshot: OfflineSnapshot; initialVehicle?: string; initialDriver?: string | null }) {
  return <div className="local-grid">
    <Field label="Nave"><select name="vehicleId" required defaultValue={initialVehicle ?? ""}>
      <option value="">Elegí una nave</option>{snapshot.vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
    </select></Field>
    <Field label="Chofer"><select name="driverId" defaultValue={initialDriver ?? ""}>
      <option value="">Sin chofer</option>{snapshot.drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select></Field>
  </div>;
}

export function SpecialForm({ snapshot, save, onSaved }: { snapshot: OfflineSnapshot; save: Save; onSaved: OnSaved }) {
  const state = useSubmit(save, onSaved);
  const [day, setDay] = useState(snapshot.today);
  const [legs, setLegs] = useState([0]);
  function build(data: FormData): OfflineCommand {
    const inputs: Leg[] = legs.map(id => {
      const zone = read(data, "zone-" + id) as Leg["zone"];
      return { ...emptyLeg, origin: read(data, "origin-" + id), destination: read(data, "destination-" + id),
        departure: read(data, "departure-" + id), arrival: read(data, "arrival-" + id), zone,
        arrivalZone: read(data, "arrivalZone-" + id) as Leg["zone"], description: read(data, "description-" + id) };
    });
    if (!inputs[0]?.departure.startsWith(day + "T")) throw new Error("El primer tramo tiene que salir el día elegido.");
    return {
      kind: "special", client: read(data, "client"), contactName: read(data, "contactName"), contactPhone: read(data, "contactPhone"),
      serviceDate: day, endDate: read(data, "endDate") || undefined, passengers: Number(read(data, "passengers")),
      notes: read(data, "notes"), totalCents: asAmount(read(data, "total")), currency: asCurrency(read(data, "currency")), legs: inputs
    };
  }
  return <form className="local-card" onSubmit={event => void state.submit(event, build)}>
    <h2>Confirmar viaje especial</h2>
    <div className="local-grid">
      <Field label="Cliente"><input name="client" required maxLength={200} /></Field>
      <Field label="Contacto"><input name="contactName" maxLength={120} /></Field>
      <Field label="Teléfono"><input name="contactPhone" type="tel" maxLength={32} /></Field>
      <TemporalField kind="date" label="Sale el" value={day} min={snapshot.today} onValueChange={setDay} required />
      <TemporalField kind="date" label="Vuelve el" name="endDate" min={day} />
      <Field label="Pasajeros"><input name="passengers" type="number" min="1" max="250" required /></Field>
      <Field label="Precio final"><input name="total" inputMode="decimal" required /></Field>
      <CurrencyField label="Moneda" name="currency" />
    </div>
    {legs.map((id, index) => <fieldset key={id}>
      <legend>Tramo {index + 1}</legend>
      <div className="local-grid">
        <Field label="Origen"><input name={`origin-${id}`} required /></Field>
        <Field label="Destino"><input name={`destination-${id}`} required /></Field>
        <TemporalField kind="datetime-local" name={`departure-${id}`} label="Salida" initialDate={day} required />
        <TemporalField kind="datetime-local" name={`arrival-${id}`} label="Llegada" initialDate={day} />
        <Field label="Huso de salida"><select name={`zone-${id}`}>{timezones.map(zone => <option key={zone}>{zone}</option>)}</select></Field>
        <Field label="Huso de llegada"><select name={`arrivalZone-${id}`}>{timezones.map(zone => <option key={zone}>{zone}</option>)}</select></Field>
      </div>
      <Field label="Detalle del tramo"><input name={`description-${id}`} maxLength={500} /></Field>
      {index > 0 && <button type="button" className="ghost-button" onClick={() => setLegs(legs.filter(item => item !== id))}>Quitar tramo</button>}
    </fieldset>)}
    {legs.length < 50 && <button type="button" className="ghost-button" onClick={() => setLegs([...legs, Math.max(...legs) + 1])}>Agregar tramo</button>}
    <Field label="Observaciones"><textarea name="notes" rows={2} maxLength={500} /></Field>
    <Submit state={state}>Confirmar viaje</Submit>
  </form>;
}

export function BookingDay({ day, setDay, snapshot, label = "Día de viaje" }: {
  day: string; setDay: (value: string) => void; snapshot: OfflineSnapshot; label?: string
}) {
  return <TemporalField kind="date" label={label} value={day} onValueChange={setDay} min={snapshot.today}
    max={shiftDateKey(snapshot.today, 90)} required />;
}
