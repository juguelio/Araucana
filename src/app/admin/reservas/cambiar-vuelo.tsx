"use client";

import { AvisoEdicion } from "./aviso-edicion";

import { useActionState, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { TripSearchBar, type Sentido, type VueloOpcion } from "@/app/reservar/[slug]/ida-y-vuelta/trip-search-bar";
import type { AdminReservationRowDto } from "@/lib/booking/types";
import { initialAdminFormState, type AdminFormState } from "../form-state";
import { updateReservationAction } from "./actions";
import { cambiosDeAlojamiento, type EdicionAlojamiento } from "./edicion-alojamiento";
import "./cambiar-vuelo.css";

const CambiarAlojamiento = dynamic(() => import("./cambiar-alojamiento").then(mod => mod.CambiarAlojamiento), {
  loading: () => <p role="status">Cargando el alojamiento…</p>
});
type Transfer = NonNullable<AdminReservationRowDto["airportTransfer"]>;
type Flight = VueloOpcion & { direction: Sentido; requiresStartedOverride: boolean };
type Props = { version?: string; code: string; transfer: Transfer; onSaved: () => void };
type SaveResult = AdminFormState & { selection?: string };

export function CambiarVuelo(props: Props) {
  // Al reabrir puede quedar pendiente la actualización del último guardado.
  const [base, setBase] = useState<Pick<Props, "version" | "transfer"> | null>(null);
  const { version, transfer } = base ?? props;
  return <FormularioVuelo {...props} key={version} version={version} transfer={transfer}
    onEdit={() => { if (!base) setBase({ version, transfer }); }} />;
}

function FormularioVuelo({ version: originalVersion, code, transfer, onSaved, onEdit }: Props & { onEdit: () => void }) {
  const [date, setDate] = useState(transfer.flightDay);
  const [direction, setDirection] = useState(transfer.direction);
  const [selected, setSelected] = useState(transfer.flightId ?? "");
  const [allowStarted, setAllowStarted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ date: string; flights: Flight[]; error?: string } | null>(null);
  const [lodging, setLodging] = useState<EdicionAlojamiento | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const query = new URLSearchParams({ date });
        const response = await fetch(`/api/v1/admin/reservations/${encodeURIComponent(code)}/flights?${query}`, { signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.flights)) throw new Error(data?.error?.message || "No pudimos cargar los vuelos.");
        if (!controller.signal.aborted) setResult({ date, flights: data.flights });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ date, flights: [], error: error instanceof Error ? error.message : "No pudimos cargar los vuelos." });
      }
    }
    void load();
    return () => controller.abort();
  }, [date, code, attempt]);

  const current = result?.date === date ? result : null;
  const flights = current?.flights.filter(flight => flight.direction === direction) ?? [];
  const options = flights.filter(flight => flight.id === transfer.flightId || !flight.requiresStartedOverride || allowStarted);
  const chosen = options.find(flight => flight.id === selected);
  const change = chosen && chosen.id !== transfer.flightId ? chosen : undefined;
  const place = cambiosDeAlojamiento(lodging);
  const flightIncomplete = !change && (direction !== transfer.direction || date !== transfer.flightDay);
  const selection = JSON.stringify([change?.id, place.fields]);
  const [saved, action, pending] = useActionState<SaveResult, FormData>(async (_previous, form) => {
    form.set("code", code);
    form.set("editVersion", originalVersion ?? "");
    form.set("origin", "flight-row");
    if (change) {
      form.set("moveFlightId", change.id);
      form.set("previousFlightId", transfer.flightId ?? "");
      if (change.requiresStartedOverride) form.set("moveAllowStarted", "on");
    }
    for (const [key, value] of Object.entries(place.fields)) form.set(key, value);
    const result = await updateReservationAction(initialAdminFormState, form);
    if (result.status === "success") onSaved();
    return { ...result, selection };
  }, initialAdminFormState);
  const feedback = saved.selection === selection ? saved : initialAdminFormState;
  const message = feedback.message || Object.values(feedback.fieldErrors).join(" ");
  function resetSelection(day: string, side: Sentido) {
    setSelected(day === transfer.flightDay && side === transfer.direction ? transfer.flightId ?? "" : "");
    setAllowStarted(false);
  }
  return <div className="reserva-vuelo-editor" onClickCapture={onEdit} onChangeCapture={onEdit} onKeyDownCapture={onEdit}>
    <AvisoEdicion code={code} version={originalVersion} />
    <fieldset className="reserva-vuelo-campos" aria-label="Vuelo del traslado" disabled={pending}>
      <TripSearchBar key={direction} openFirstFlight edicionDeVuelo={{
        lugar: place.label || transfer.otherPlace,
        alojamiento: <CambiarAlojamiento code={code} edit={lodging} setEdit={setLodging} disabled={pending} arrival={direction === "ARRIVAL"} />,
        pieDeVuelos: flights.some(flight => flight.id !== transfer.flightId && flight.requiresStartedOverride) && <label className="reserva-vuelo-check">
          <input type="checkbox" checked={allowStarted} onChange={event => {
            setAllowStarted(event.target.checked);
            if (!event.target.checked && change?.requiresStartedOverride) setSelected("");
          }} /> Incluir vuelos cuya operación ya empezó
        </label>,
        errorDeCarga: current?.error && <div role="alert" className="reserva-vuelo-error">
          {current.error} <button type="button" className="table-link" onClick={() => { setResult(null); setAttempt(a => a + 1); }}>Reintentar</button>
        </div>
      }} tramos={[{
        sentido: direction, etapa: "Vuelo", titulo: direction === "ARRIVAL" ? "Llegadas a CPC" : "Salidas de CPC",
        pregunta: "", fecha: date, minimo: "", opciones: options, elegido: selected, cargando: !current
      }]} onPedirOrden={side => { setDirection(side); resetSelection(date, side); }}
        onFecha={(_, day) => { setDate(day); resetSelection(day, direction); }} onVuelo={(_, id) => setSelected(id)} />
    </fieldset>
    <form action={action} className="reserva-vuelo-guardar">
      {flightIncomplete && place.changed && <p role="status">Elegí un vuelo para el nuevo día o sentido.</p>}
      {message && <p role="alert" className="reserva-vuelo-error">{message}</p>}
      {feedback.confirmation && <>
        <input type="hidden" name="confirmedTotals" value={feedback.confirmation} />
        <label className="reserva-vuelo-check"><input key={feedback.confirmation} type="checkbox" name="acknowledgeTotalChange" required /> Confirmo el nuevo importe del pago</label>
      </>}
      <button type="submit" className="button" disabled={pending || (!change && !place.changed) || !place.valid || flightIncomplete}>{pending ? "Guardando…" : "Guardar cambio"}</button>
    </form>
  </div>;
}
