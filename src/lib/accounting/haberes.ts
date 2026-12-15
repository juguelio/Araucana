import { centavosDePago } from "./sueldos";

export const canales = {
  bpnCents: "BPN", patagoniaCents: "Banco Patagonia", transferCents: "Otra transferencia", cashCents: "Efectivo"
} as const;
export const camposImporte = {
  receiptCents: "Neto del recibo", extraCents: "Adicionales fuera del recibo",
  manualAdvanceCents: "Otros adelantos entregados", includedAdvanceCents: "Adelantos ya descontados en el recibo",
  ...canales
} as const;
export type ImportesHaberes = Record<keyof typeof camposImporte, number>;
export type Registrado = { recordedAdvanceCents: number; recordedPaymentCents: number };
export type DestinoBpn = { cbu: string; cuit: string; destinationName: string };
export type MonedaHaberes = "ARS" | "USD";
export const periodoValido = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const monedaValida = (s: string): s is MonedaHaberes => s === "ARS" || s === "USD";
export const rutaHaberes = "/admin/contabilidad/haberes";
export const sinMovimientos: Registrado = { recordedAdvanceCents: 0, recordedPaymentCents: 0 };

export function importeOpcional(s: string) {
  if (!s.trim() || /^0+(?:,0{1,2})?$/.test(s.trim())) return 0;
  return centavosDePago(s);
}

export function balanceHaberes(fila: ImportesHaberes & Registrado) {
  const adelantos = fila.recordedAdvanceCents + fila.manualAdvanceCents;
  const pendiente = fila.receiptCents + fila.extraCents - (adelantos - fila.includedAdvanceCents) - fila.recordedPaymentCents;
  const distribuido = fila.bpnCents + fila.patagoniaCents + fila.transferCents + fila.cashCents;
  return { pendiente, distribuido, diferencia: pendiente - distribuido, adelantos };
}

export function revisarHaberes(fila: ImportesHaberes & Registrado & DestinoBpn) {
  const { diferencia, adelantos } = balanceHaberes(fila);
  if (fila.includedAdvanceCents > adelantos) return "El recibo descuenta más adelantos que los entregados.";
  if (diferencia !== 0) return diferencia > 0 ? "Falta distribuir parte del saldo." : "La distribución supera el saldo.";
  if (fila.bpnCents && (!/^\d{22}$/.test(fila.cbu) || !/^\d{11}$/.test(fila.cuit) || !fila.destinationName.trim()))
    return "Completá el titular, el CBU de 22 dígitos y el CUIT de 11 dígitos.";
  return "";
}

export function fechaAcreditable(fecha: string, hoy: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha <= hoy) return false;
  const dia = new Date(fecha + "T00:00:00Z");
  return Number.isFinite(dia.getTime()) && dia.toISOString().startsWith(fecha) && ![0, 6].includes(dia.getUTCDay());
}
