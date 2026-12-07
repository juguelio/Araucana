"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TemporalField } from "@/components/temporal/temporal-field";
import "@/app/admin/reservas/row-modal.css";

export type ManualFlight = { number: string; time: string; airline: string; origin: string; pickupTime?: string };
export const emptyFlight: ManualFlight = { number: "", time: "", airline: "", origin: "" };

export function ManualFlightButton({ value, direction, leg, coordinatePickup = false, onChange }: {
  value: ManualFlight | null;
  direction: "ARRIVAL" | "DEPARTURE";
  leg?: string;
  coordinatePickup?: boolean;
  onChange: (flight: ManualFlight | null) => void;
}) {
  const [draft, setDraft] = useState<ManualFlight | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const numberInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const open = draft !== null;
  const showPickup = coordinatePickup && direction === "DEPARTURE";
  const sameTime = showPickup && Boolean(draft?.pickupTime) && draft?.pickupTime === draft?.time;
  useEffect(() => {
    if (open) {
      dialog.current?.showModal();
      numberInput.current?.focus();
    }
  }, [open]);

  return <>
    <button type="button" className="manual-flight-trigger" aria-haspopup="dialog" onClick={() => setDraft(value ?? emptyFlight)}>
      {value ? `Editar vuelo privado · ${value.number} · ${value.time}` : "Mi vuelo no está en la lista (vuelo privado)"}
      {leg && ` · ${leg}`}
    </button>
    {draft && createPortal(<dialog className="fleet-docs-modal manual-flight-dialog" ref={dialog}
      aria-labelledby={titleId} onClose={() => setDraft(null)}>
      <header className="fleet-docs-head">
        <h2 id={titleId}>Vuelo privado{leg && ` · ${leg}`}</h2>
        <button className="fleet-docs-close" type="button" aria-label="Cerrar" onClick={() => dialog.current?.close()}>×</button>
      </header>
      <form className="reservas-modal-form" onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        if (draft.number.trim().length < 3 || !draft.time || sameTime) return;
        onChange({ ...draft, number: draft.number.trim().toUpperCase() });
        dialog.current?.close();
      }}>
        <label>Número de vuelo o matrícula
          <input ref={numberInput} required minLength={3} maxLength={24} placeholder="Ej. LV-BET" value={draft.number}
            onChange={event => setDraft({ ...draft, number: event.target.value })} />
        </label>
        <TemporalField label={direction === "ARRIVAL" ? "Hora de llegada" : "Hora de salida"} kind="time" required
          value={draft.time} onValueChange={time => setDraft({ ...draft, time })} />
        {showPickup && <>
          <TemporalField label="Coordinar recorrida" kind="time" value={draft.pickupTime ?? ""}
            onValueChange={pickupTime => setDraft({ ...draft, pickupTime })} />
          {sameTime && <small role="alert">La recorrida debe empezar antes de la salida del vuelo.</small>}
          {draft.time && draft.pickupTime && draft.pickupTime > draft.time && <small>La recorrida empieza el día anterior al vuelo.</small>}
        </>}
        <label>Aerolínea u operador (opcional)
          <input maxLength={60} value={draft.airline} onChange={event => setDraft({ ...draft, airline: event.target.value })} />
        </label>
        <label>{direction === "ARRIVAL" ? "Desde dónde viene (opcional)" : "A dónde va (opcional)"}
          <input maxLength={80} value={draft.origin} onChange={event => setDraft({ ...draft, origin: event.target.value })} />
        </label>
        {value && <button type="button" className="manual-flight-trigger" onClick={() => {
          onChange(null);
          dialog.current?.close();
        }}>Volver a elegir de la lista</button>}
        <div className="manual-flight-actions">
          <button className="ghost-button" type="button" onClick={() => dialog.current?.close()}>Cancelar</button>
          <button className="button" type="submit" disabled={draft.number.trim().length < 3 || !draft.time || sameTime}>Guardar vuelo</button>
        </div>
      </form>
    </dialog>, document.body)}
  </>;
}
