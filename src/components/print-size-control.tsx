"use client";

import { useEffect, useId, useRef, useState } from "react";
import "./print-size-control.css";

export function PrintSizeControl({ label, value, min, max, unit, onChange, onReset, buttonStep = 2, resetLabel = "Original" }: {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  buttonStep?: number;
  resetLabel?: string;
  onChange: (value: number) => void;
  onReset?: () => void;
}) {
  const id = useId();
  const slider = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const number = draft.trim() ? Number(draft) : value;
    const valid = Math.round(Math.min(max, Math.max(min, Number.isFinite(number) ? number : value)));
    setDraft(String(valid));
    if (valid !== value) onChange(valid);
  };
  return (
    <div className="print-size-control">
      <div className="print-size-label">
        <label htmlFor={id}>{label}</label>
        {onReset && (
          <button className="print-size-reset" type="button" aria-label={resetLabel === "Original" ? `Restaurar tamaño de ${label}` : `${resetLabel} · ${label}`} onClick={() => {
            onReset();
            slider.current?.focus();
          }}>{resetLabel}</button>
        )}
      </div>
      <div className="print-size-number">
        <button type="button" aria-label={`Reducir ${label}`} disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - buttonStep))}>−</button>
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
          onClick={() => onChange(Math.min(max, value + buttonStep))}>+</button>
      </div>
      <input ref={slider} type="range" min={min} max={max} step={1} value={value}
        aria-label={`${label}, deslizador`} aria-valuetext={`${value} ${unit}`}
        onChange={event => onChange(Number(event.target.value))} />
    </div>
  );
}
