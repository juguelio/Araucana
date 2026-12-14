import { createDayPeriod } from "@/lib/accounting/period";
import { fechaUTC, sumarDias } from "@/lib/school-runs/week";

export const rutaCaja = "/admin/contabilidad/caja";
export const rutaCajaAdministrativa = "/admin/contabilidad/caja-administrativa";
export const vistas = { servicios: "Por servicio", choferes: "Por chofer", medios: "Por medio de pago" };
export type VistaCaja = keyof typeof vistas;
export type Seleccion = { vista: VistaCaja; moneda: string; grupo?: string; medio?: string; vuelo?: string; viaje?: string; pago?: string; pagina?: number; origen?: string };

const etiqueta = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function periodoCaja(solicitada: string | undefined, hoy: string) {
  const fecha = solicitada && fechaUTC(solicitada) ? solicitada : hoy;
  const periodo = createDayPeriod(fecha);
  return {
    periodo, fecha, mes: fecha.slice(0, 7), anterior: sumarDias(fecha, -1), siguiente: sumarDias(fecha, 1),
    actual: fecha === hoy, texto: etiqueta.format(periodo.from)
  };
}

export function enlaceCaja(fecha: string, seleccion: Seleccion) {
  const q = new URLSearchParams({ fecha });
  if (seleccion.vista !== "servicios") q.set("vista", seleccion.vista);
  if (seleccion.moneda) q.set("moneda", seleccion.moneda);
  if (seleccion.grupo) q.set("grupo", seleccion.grupo);
  if (seleccion.medio) q.set("medio", seleccion.medio);
  if (seleccion.vuelo) q.set("vuelo", seleccion.vuelo);
  if (seleccion.viaje) q.set("viaje", seleccion.viaje);
  if (seleccion.pago) q.set("pago", seleccion.pago);
  if (seleccion.pagina && seleccion.pagina > 1) q.set("pagina", String(seleccion.pagina));
  if (seleccion.origen) q.set("origen", seleccion.origen);
  return rutaCaja + "?" + q;
}
