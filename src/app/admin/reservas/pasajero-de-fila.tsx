"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { errorDeMenores, totalAlEditar } from "@/lib/booking/reservation-edit";
import { initialAdminFormState, type AdminFormState } from "../form-state";
import { FieldError } from "../form-ui";
import { PassengerFields, type PassengerDraft } from "./[code]/passenger-form";
import { updateReservationAction } from "./actions";
import { reservationNotice } from "./notices";
import { leerPasajeroDeFila } from "./pasajero-datos";
import { RowModal } from "./row-modal";
import "./pasajero-de-fila.css";

type Datos = NonNullable<Awaited<ReturnType<typeof leerPasajeroDeFila>>>;

export function PasajeroDeFila({ code, codigo, nombre, listQuery, children }: {
  code: string; codigo: string; nombre: string; listQuery: string; children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const cell = useRef<HTMLDivElement>(null);
  function toggle(next: boolean) {
    setOpen(next);
    if (!next) cell.current?.querySelector("button")?.focus({ preventScroll: true });
  }
  return <div ref={cell} className="reservas-fila-pasajero">
    <RowModal trigger={children} triggerClassName="reservas-pasajero-boton"
      triggerLabel={`Editar pasajero y cantidades de ${nombre} · ${codigo}`}
      title="Editar pasajero" eyebrow={codigo} modalClassName="reservas-modal-pasajero" open={open} onOpenChange={toggle}>
      <CargarPasajero code={code} onSaved={() => {
        toggle(false);
        router.replace(reservationNotice("/admin/reservas", "Cambios guardados.", listQuery), { scroll: false });
      }} />
    </RowModal>
  </div>;
}

function CargarPasajero({ code, onSaved }: { code: string; onSaved: () => void }) {
  const [data, setData] = useState<Datos | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    leerPasajeroDeFila(code).then(result => {
      if (!active) return;
      if (result) setData(result);
      else setError("No encontramos la reserva.");
    }).catch(() => { if (active) setError("No pudimos cargar los datos del pasajero."); });
    return () => { active = false; };
  }, [code, attempt]);
  if (error) return <p role="alert">{error} <button type="button" className="table-link"
    onClick={() => { setError(""); setAttempt(value => value + 1); }}>Reintentar</button></p>;
  if (!data) return <p role="status">Cargando pasajero…</p>;
  return <FormularioPasajero code={code} data={data} onSaved={onSaved} />;
}

const camposCantidad = [
  { name: "passengerCount", label: "Total de pasajeros", min: 1 },
  { name: "halfFareCount", label: "Media tarifa (4 a 8 años)", min: 0 },
  { name: "freeFareCount", label: "Sin cargo (menores de 4)", min: 0 }
] as const;

function FormularioPasajero({ code, data, onSaved }: { code: string; data: Datos; onSaved: () => void }) {
  const [passenger, setPassenger] = useState<PassengerDraft>({ ...data.passenger, nationality: data.passenger.nationality ?? "" });
  const [counts, setCounts] = useState({
    passengerCount: String(data.passengerCount), halfFareCount: String(data.halfFareCount), freeFareCount: String(data.freeFareCount)
  });
  const [stops, setStops] = useState(data.stops.map(stop => String(stop.passengers)));
  const [accepted, setAccepted] = useState("");
  const [corrected, setCorrected] = useState(false);
  const editedFields = (Object.keys(passenger) as (keyof PassengerDraft)[]).filter(key => passenger[key].trim() !== (data.passenger[key] ?? "").trim());
  const editedCounts = camposCantidad.filter(({ name }) => counts[name] !== String(data[name]));
  const editedStops = stops.some((value, i) => value !== String(data.stops[i].passengers));
  const countsChanged = !data.countLock && (editedCounts.length > 0 || editedStops);
  const total = data.isPrivate ? stops.reduce((sum, value) => sum + Number(value), 0) : Number(counts.passengerCount);
  const quantities = { passengerCount: total, halfFareCount: Number(counts.halfFareCount), freeFareCount: Number(counts.freeFareCount) };
  const valid = (value: string, min: number) => value.trim() !== "" && Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= MAX_STORED_PASSENGERS;
  const invalidCount = camposCantidad.some(({ name, min }) => !valid(counts[name], min)) || stops.some(value => !valid(value, 1)) || total > MAX_STORED_PASSENGERS;
  const quantityError = countsChanged && (invalidCount ? "Ingresá cantidades enteras dentro del rango permitido." : errorDeMenores(quantities));
  const price = data.price && countsChanged && !quantityError
    ? totalAlEditar({ basis: data.price, totalCents: data.totalCents, ...quantities, ...data.charges }).totalCents : data.totalCents;

  const [state, action, pending] = useActionState(async (previous: AdminFormState, form: FormData) => {
    const changes = new FormData();
    changes.set("code", code);
    changes.set("origin", "passenger-row");
    for (const key of editedFields) changes.set(key, passenger[key]);
    if (countsChanged && !data.isPrivate) for (const { name } of editedCounts) changes.set(name, counts[name]);
    if (countsChanged && data.isPrivate) data.stops.forEach((stop, i) => {
      changes.append("privateStop", stop.destination);
      changes.append("previousStopPassengers", String(stop.passengers));
      changes.append("stopPassengers", stops[i]);
    });
    if (form.get("acknowledgeTotalChange") === "on") {
      changes.set("acknowledgeTotalChange", "on");
      changes.set("confirmedTotals", accepted);
    }
    setCorrected(false);
    const result = await updateReservationAction(previous, changes);
    if (result.status === "success") onSaved();
    return result;
  }, initialAdminFormState);
  const feedback = corrected ? initialAdminFormState : state;
  const confirmation = feedback.confirmation ?? (data.paid && price !== data.totalCents ? `${data.totalCents}:${price}` : "");
  const [before, after] = confirmation ? confirmation.split(":").map(Number) : [data.totalCents, price];
  const canSave = (editedFields.length > 0 || countsChanged) && !quantityError && (!confirmation || accepted === confirmation);
  const formError = feedback.message || feedback.fieldErrors.privateStopCounts || feedback.fieldErrors.minors || (!feedback.confirmation && feedback.fieldErrors.totalChange);
  function changingCounts() { setAccepted(""); setCorrected(true); }

  return <form action={action} className="pasajero-form" noValidate>
    <fieldset className="pasajero-seccion" disabled={pending}>
      <legend>Datos del titular</legend>
      <div className="pasajero-datos-grid">
        <PassengerFields passenger={passenger} optionalDocument={data.airport} errors={feedback.fieldErrors} disabled={pending}
          autoFocusField={data.passenger.documentId ? "firstName" : "documentId"}
          onChange={(key, value) => { setPassenger(current => ({ ...current, [key]: value })); setCorrected(true); }} />
      </div>
    </fieldset>
    <fieldset className="pasajero-seccion" disabled={pending}>
      <legend>{data.isPrivate ? "Pasajeros por parada" : "Cantidades"}</legend>
      {data.countLock ? <p className="pasajero-ayuda">{data.passengerCount} {data.passengerCount === 1 ? "pasajero" : "pasajeros"} · {data.countLock}</p>
        : data.isPrivate ? <div className="pasajero-paradas">
          {data.stops.map((stop, i) => <label key={i}>{stop.destination}
            <input type="number" min={1} max={MAX_STORED_PASSENGERS} step={1} inputMode="numeric" value={stops[i]}
              onChange={event => { setStops(stops.map((old, index) => index === i ? event.target.value : old)); changingCounts(); }} />
          </label>)}
        </div> : <>
          <div className="pasajero-cantidades-grid">{camposCantidad.map(({ name, label, min }) => <label key={name}>
            {label}<input name={name} type="number" min={min} max={MAX_STORED_PASSENGERS} step={1} inputMode="numeric" value={counts[name]}
              aria-invalid={Boolean(feedback.fieldErrors[name])} aria-describedby={feedback.fieldErrors[name] ? `fila-${name}-error` : undefined}
              onChange={event => { setCounts({ ...counts, [name]: event.target.value }); changingCounts(); }} />
            <FieldError id={`fila-${name}-error`} message={feedback.fieldErrors[name]} />
          </label>)}</div>
          <p className="pasajero-ayuda">Los menores están incluidos en el total de pasajeros.</p>
        </>}
      {quantityError && <p className="field-error" role="alert">{quantityError}</p>}
    </fieldset>
    {formError && <p className="field-error" role="alert">{formError}</p>}
    {confirmation && <label className="pasajero-confirmar">
      <input type="checkbox" name="acknowledgeTotalChange" checked={accepted === confirmation} disabled={pending}
        onChange={event => setAccepted(event.target.checked ? confirmation : "")} />
      Confirmo actualizar el pago de {formatPrice(before, data.currency)} a {formatPrice(after, data.currency)}.
    </label>}
    <footer className="pasajero-pie">
      <span>Total de la reserva <strong>{formatPrice(after, data.currency)}</strong></span>
      <button type="submit" className="button" disabled={pending || !canSave}>{pending ? "Guardando…" : "Guardar cambios"}</button>
    </footer>
  </form>;
}
