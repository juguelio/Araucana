/** Formatos compartidos por el ranking y la ficha de clientes corporativos. */
import type { Plata } from "@/lib/clients/clientes-corporativos";

const formatos = new Map<string, Intl.NumberFormat>();
/** «$ 1.250.000» o «US$ 3.000», con centavos cuando corresponden. */
export function plata(centavos: number, moneda = "ARS") {
  let formato = formatos.get(moneda);
  if (!formato) {
    formato = new Intl.NumberFormat("es-AR", { style: "currency", currency: moneda, minimumFractionDigits: 0, maximumFractionDigits: 2 });
    formatos.set(moneda, formato);
  }
  return formato.format(centavos / 100);
}

export const enPesos = (lista: readonly Plata[]) => lista.find((p) => p.moneda === "ARS");
export const otrasMonedas = (lista: readonly Plata[]) => lista.filter((p) => p.moneda !== "ARS");

export const FECHA = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "UTC" });
export const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export const ESTADOS: Record<string, string> = { PENDING: "Pendiente", CONFIRMED: "Confirmado", COMPLETED: "Realizado", CANCELLED: "Cancelado" };

/** El link a la ficha del cliente: en el CRM operativo. */
export const hrefFicha = (nombre: string, anio?: number, vista?: string) =>
  `/admin/clientes?${new URLSearchParams({ cliente: nombre, ...(vista ? { vista } : {}), ...(anio ? { anio: String(anio) } : {}) })}`;

export const hrefReservasAgencia = (nombre: string) =>
  hrefFicha(nombre, undefined, "reservas");
