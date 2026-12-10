"use client";

import type { CSSProperties } from "react";
import { PrintSizeControl } from "./print-size-control";

// Los valores iniciales ubican el deslizador. El papel conserva sus tamaños originales hasta que se cambia un valor.
const headings = [
  { key: "title", label: "Título principal", initial: 14, max: 36 },
  { key: "service-title", label: "Título del servicio", initial: 10, max: 32 },
  { key: "header-text", label: "Textos del encabezado y fecha", initial: 8, max: 26 }
] as const;

const columns = [
  { key: "column-title", label: "Títulos de columnas", initial: 7, max: 24 },
  { key: "passenger", label: "Nombre del pasajero", initial: 10, max: 28 },
  { key: "quantity", label: "Cantidad", initial: 7, max: 24 },
  { key: "location", label: "Alojamiento o parada", initial: 10, max: 28 },
  { key: "payment", label: "Pago", initial: 7, max: 24 },
  { key: "phone", label: "Teléfono", initial: 7, max: 28 },
  { key: "payment-method", label: "Forma de pago", initial: 6, max: 24 }
] as const;

type FontField = (typeof headings | typeof columns)[number];
export type PrintFontSizes = Partial<Record<FontField["key"], number>>;

export function printFontStyle(sizes: PrintFontSizes): CSSProperties {
  return Object.fromEntries(Object.entries(sizes).map(([key, size]) => [`--service-print-font-${key}`, `${size}pt`]));
}

export function PrintTypography({ sizes, onChange, hasColumns, hasPaymentMethod }: {
  sizes: PrintFontSizes;
  onChange: (sizes: PrintFontSizes) => void;
  hasColumns: boolean;
  hasPaymentMethod: boolean;
}) {
  function control({ key, label, initial, max }: FontField) {
    const size = sizes[key];
    return (
      <PrintSizeControl key={key} label={label} value={size ?? initial} min={6} max={max} unit="pt"
        onChange={(value) => onChange({ ...sizes, [key]: value })}
        onReset={size === undefined ? undefined : () => {
          const next = { ...sizes };
          delete next[key];
          onChange(next);
        }} />
    );
  }

  return (
    <section className="service-print-typography" aria-label="Tamaños de letra">
      <h3>Tamaños de letra</h3>
      <details>
        <summary>Encabezado</summary>
        <div className="service-print-font-controls">{headings.map(control)}</div>
      </details>
      {hasColumns && (
        <details>
          <summary>Columnas</summary>
          <div className="service-print-font-controls">
            {columns.filter(({ key }) => key !== "payment-method" || hasPaymentMethod).map(control)}
          </div>
        </details>
      )}
      {Object.keys(sizes).length > 0 && (
        <button className="ghost-button" type="button" onClick={() => onChange({})}>Restaurar tamaños</button>
      )}
    </section>
  );
}
