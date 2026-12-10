import { createDayPeriod, createMonthPeriod, createWeekPeriod } from "@/lib/accounting/period";
import { fechaUTC, sumarDias } from "@/lib/school-runs/week";

export const rutaCaja = "/admin/contabilidad/caja";
export const vistas = { servicios: "Por servicio", choferes: "Por chofer", medios: "Por medio de pago" };
export type VistaCaja = keyof typeof vistas;
export const periodos = { dia: "Día", semana: "Semana", mes: "Mes" };
export type PeriodoCaja = keyof typeof periodos;
type Params = Record<string, string | undefined>;
export type Seleccion = { vista: VistaCaja; moneda: string; grupo?: string; medio?: string; vuelo?: string; pago?: string; pagina?: number };

const etiqueta = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const clave = (dia: Date) => dia.toISOString().slice(0, 10);

export function periodoCaja(params: Params, hoy: string) {
  const tipo: PeriodoCaja = params.periodo === "dia" || params.periodo === "semana" ? params.periodo : "mes";
  const mes = params.month && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : hoy.slice(0, 7);
  const fecha = tipo === "mes" ? (hoy.startsWith(mes) ? hoy : mes + "-01")
    : params.fecha && fechaUTC(params.fecha) ? params.fecha : hoy;
  const periodo = tipo === "mes" ? createMonthPeriod(mes) : tipo === "semana" ? createWeekPeriod(fecha) : createDayPeriod(fecha);
  const inicio = clave(periodo.from);
  const fin = clave(periodo.to);
  const texto = tipo === "mes" ? periodo.label : tipo === "dia" ? etiqueta.format(periodo.from)
    : etiqueta.formatRange(periodo.from, new Date(+periodo.to - 1));
  const anterior = sumarDias(inicio, -1);
  const actual = hoy >= inicio && hoy < fin;
  return { tipo, periodo, fecha, mes: fecha.slice(0, 7), anterior, siguiente: fin, actual, texto };
}

export function enlaceCaja(tipo: PeriodoCaja, fecha: string, seleccion: Seleccion) {
  const q = new URLSearchParams(tipo === "mes" ? { month: fecha.slice(0, 7) } : { periodo: tipo, fecha });
  if (seleccion.vista !== "servicios") q.set("vista", seleccion.vista);
  if (seleccion.moneda) q.set("moneda", seleccion.moneda);
  if (seleccion.grupo) q.set("grupo", seleccion.grupo);
  if (seleccion.medio) q.set("medio", seleccion.medio);
  if (seleccion.vuelo) q.set("vuelo", seleccion.vuelo);
  if (seleccion.pago) q.set("pago", seleccion.pago);
  if (seleccion.pagina && seleccion.pagina > 1) q.set("pagina", String(seleccion.pagina));
  return rutaCaja + "?" + q;
}
