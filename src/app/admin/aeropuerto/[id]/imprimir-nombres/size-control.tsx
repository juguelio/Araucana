"use client";

import { useEffect, useId, useState } from "react";

export function SizeControl({ label, value, min, max, unit, onChange }: {
  label: string; value: number; min: number; max: number; unit: string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const number = draft.trim() ? Number(draft) : value;
    const valid = Math.round(Math.min(max, Math.max(min, Number.isFinite(number) ? number : value)));
    setDraft(String(valid));
    if (valid !== value) onChange(valid);
  };
  return (
    <div className="cartel-tamano">
      <label htmlFor={id}>{label}</label>
      <div className="cartel-tamano-numero">
        <button type="button" aria-label={`Reducir ${label}`} disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 2))}>−</button>
        <input id={id} type="number" min={min} max={max} step={1} value={draft}
          aria-describedby={`${id}-unidad`}
          onChange={event => {
            setDraft(event.target.value);
            const number = Number(event.target.value);
            if (event.target.value && Number.isFinite(number) && number >= min && number <= max) onChange(Math.round(number));
          }}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key === "Enter") { event.preventDefault(); commit(); }
          }}
        />
        <span id={`${id}-unidad`}>{unit}</span>
        <button type="button" aria-label={`Agrandar ${label}`} disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 2))}>+</button>
      </div>
      <input type="range" min={min} max={max} step={1} value={value}
        aria-label={`${label}, deslizador`} onChange={event => onChange(Number(event.target.value))} />
    </div>
  );
}
