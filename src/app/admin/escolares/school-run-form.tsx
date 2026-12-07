"use client";

import { startTransition, useActionState, useId, useState, type ReactNode } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { parseTemporal } from "@/components/temporal/values";
import { saveSchoolRun } from "./actions";

export function SchoolRunForm({ children }: { children: ReactNode }) {
  const [error, save, pending] = useActionState(saveSchoolRun, "");
  return <form action={save} aria-busy={pending} onSubmit={event => {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    startTransition(() => save(form));
  }}>
    {error && <p className="form-error" role="alert">{error}</p>}
    <fieldset disabled={pending} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      {children}
    </fieldset>
  </form>;
}

export function ShiftField({ initial }: { initial: string }) {
  const id = useId();
  const [shift, setShift] = useState(initial);
  const time = parseTemporal("time", shift);
  return <div className="school-shift">
    <label htmlFor={id}>Turno u horario</label>
    <div className="school-shift-controls">
      <input id={id} name="shift" required maxLength={100} value={shift} onChange={event => setShift(event.target.value)}
        onBlur={() => { if (time) setShift(time); }} />
      <TemporalField kind="time" aria-label="Hora del servicio" value={time ?? ""} pickerLabel="Elegir hora" onValueChange={setShift} />
    </div>
  </div>;
}
