"use client";

import { useActionState, useEffect, useState } from "react";
import { TripSearchBar, type Sentido, type VueloOpcion } from "@/app/reservar/[slug]/ida-y-vuelta/trip-search-bar";
import type { AdminReservationRowDto } from "@/lib/booking/types";
import { initialAdminFormState, type AdminFormState } from "../form-state";
import { updateReservationAction } from "./actions";
import "./cambiar-vuelo.css";

type Transfer = NonNullable<AdminReservationRowDto["airportTransfer"]>;
type Flight = VueloOpcion & { direction: Sentido; requiresStartedOverride: boolean };
type Props = { code: string; transfer: Transfer; listQuery: string };
type SaveResult = AdminFormState & { flightId?: string };

async function saveFlight(_previous: SaveResult, form: FormData): Promise<SaveResult> {
  const result = await updateReservationAction(initialAdminFormState, form);
  return { ...result, flightId: String(form.get("moveFlightId")) };
}

export function CambiarVuelo({ code, transfer, listQuery }: Props) {
  const [date, setDate] = useState(transfer.flightDay);
  const [direction, setDirection] = useState(transfer.direction);
  const [selected, setSelected] = useState(transfer.flightId ?? "");
  const [allowStarted, setAllowStarted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ date: string; flights: Flight[]; error?: string } | null>(null);
  const [saved, action, pending] = useActionState<SaveResult, FormData>(saveFlight, initialAdminFormState);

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
  const feedback = change && change.id === saved.flightId ? saved : initialAdminFormState;
  const message = feedback.message || Object.values(feedback.fieldErrors).join(" ");
  function resetSelection(day: string, side: Sentido) {
    setSelected(day === transfer.flightDay && side === transfer.direction ? transfer.flightId ?? "" : "");
    setAllowStarted(false);
  }
  return <div className="reserva-vuelo-editor">
    <fieldset className="reserva-vuelo-campos" aria-label="Vuelo del traslado" disabled={pending}>
      <TripSearchBar key={direction} openFirstFlight edicionDeVuelo={{
        lugar: transfer.otherPlace,
        errorDeCarga: current?.error && <div role="alert" className="reserva-vuelo-error">
          {current.error} <button type="button" className="table-link" onClick={() => { setResult(null); setAttempt(a => a + 1); }}>Reintentar</button>
        </div>
      }} tramos={[{
        sentido: direction, etapa: "Vuelo", titulo: direction === "ARRIVAL" ? "Llegadas a CPC" : "Salidas de CPC",
        pregunta: "", fecha: date, minimo: "", opciones: options, elegido: selected, cargando: !current
      }]} onPedirOrden={side => { setDirection(side); resetSelection(date, side); }}
        onFecha={(_, day) => { setDate(day); resetSelection(day, direction); }} onVuelo={(_, id) => setSelected(id)} />
      {flights.some(flight => flight.id !== transfer.flightId && flight.requiresStartedOverride) && <label className="reserva-vuelo-check">
        <input type="checkbox" checked={allowStarted} onChange={event => {
          setAllowStarted(event.target.checked);
          if (!event.target.checked && change?.requiresStartedOverride) setSelected("");
        }} /> Incluir vuelos cuya operación ya empezó
      </label>}
    </fieldset>
    <form action={action} className="reserva-vuelo-guardar">
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="listQuery" value={listQuery} />
      <input type="hidden" name="previousFlightId" value={transfer.flightId ?? ""} />
      <input type="hidden" name="moveFlightId" value={change?.id ?? ""} />
      {change?.requiresStartedOverride && <input type="hidden" name="moveAllowStarted" value="on" />}
      {message && <p role="alert" className="reserva-vuelo-error">{message}</p>}
      {feedback.confirmation && <>
        <input type="hidden" name="confirmedTotals" value={feedback.confirmation} />
        <label className="reserva-vuelo-check"><input key={feedback.confirmation} type="checkbox" name="acknowledgeTotalChange" required /> Confirmo el nuevo importe del pago</label>
      </>}
      <button type="submit" className="button" disabled={!change || pending}>{pending ? "Guardando…" : "Guardar cambio"}</button>
    </form>
  </div>;
}
