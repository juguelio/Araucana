"use client";

import { QuantityPicker } from "@/app/reservar/[slug]/passenger-fields";
import { MAX_STORED_PASSENGERS, seatsFromFares, type FareCounts } from "@/lib/booking/passenger-fares";
import "./contadores-de-pasajeros.css";

export const tarifasDePasajeros = [
  { tipo: "full", campo: "passengerCount", etiqueta: "Pasajeros con tarifa completa", minimo: 1 },
  { tipo: "half", campo: "halfFareCount", etiqueta: "Menores de 4 a 8 años · media tarifa", minimo: 0 },
  { tipo: "free", campo: "freeFareCount", etiqueta: "Menores de 4 años · sin cargo", minimo: 0 }
] as const;

export function ContadoresDePasajeros({ value, onChange, max = MAX_STORED_PASSENGERS, disabled, errors }: {
  value: FareCounts;
  onChange: (tipo: keyof FareCounts, cantidad: number) => void;
  max?: number;
  disabled?: boolean;
  errors: Record<string, string | undefined>;
}) {
  const lugares = seatsFromFares(value);
  return <div className="contadores-pasajeros">{tarifasDePasajeros.map(({ tipo, campo, etiqueta, minimo }) => (
    <QuantityPicker key={tipo} id={`campo-${campo}`} icon={tipo} label={etiqueta} min={minimo}
      max={max - lugares + value[tipo]} value={value[tipo]} disabled={disabled} error={errors[campo]}
      onChange={cantidad => onChange(tipo, cantidad)} />
  ))}</div>;
}
