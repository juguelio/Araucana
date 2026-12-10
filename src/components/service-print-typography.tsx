"use client";

import { useId, type CSSProperties } from "react";

const headings = [
  { key: "title", label: "Título principal", max: 36 },
  { key: "service-title", label: "Título del servicio", max: 32 },
  { key: "header-text", label: "Textos del encabezado y fecha", max: 26 }
] as const;

const columns = [
  { key: "column-title", label: "Títulos de columnas", max: 24 },
  { key: "passenger", label: "Nombre del pasajero", max: 28 },
  { key: "quantity", label: "Cantidad", max: 24 },
  { key: "location", label: "Alojamiento o parada", max: 28 },
  { key: "payment", label: "Pago", max: 24 },
  { key: "phone", label: "Teléfono", max: 28 },
  { key: "payment-method", label: "Forma de pago", max: 24 }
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
  const id = useId();
  function control({ key, label, max }: FontField) {
    const fieldId = `${id}-${key}`;
    return (
      <div className="service-print-font-control" key={key}>
        <label htmlFor={fieldId}>{label}</label>
        <select id={fieldId} value={sizes[key] ?? ""} onChange={(event) => {
          const next = { ...sizes };
          if (event.target.value) next[key] = Number(event.target.value);
          else delete next[key];
          onChange(next);
        }}>
          <option value="">Original</option>
          {Array.from({ length: max - 5 }, (_, index) => index + 6).map((size) => (
            <option key={size} value={size}>{size} pt</option>
          ))}
        </select>
      </div>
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
