import type { Prisma } from "@prisma/client";
import { listPeriods } from "@/lib/admin/list-period";
import { statuses } from "@/lib/special-trips/data";
import { ultimoDia, whereNoTerminado, whereSolapa, whereVigenteEn } from "@/lib/special-trips/rango";
import { esPedidoWeb } from "@/lib/special-trips/pedido-web";

/**
 * Lógica pura del listado de viajes especiales: vistas rápidas, meses con viajes,
 * etiquetas de fecha y tono de cada fila. `serviceDate` es un DATE guardado a las
 * 00:00Z, así que todo se formatea en UTC; «hoy» llega ya resuelto en hora argentina.
 */

export const vistasRapidas = {
  semana: "Esta semana",
  pendientes: "Pendientes",
  realizados: "Realizados",
  sinNave: "Confirmados sin nave"
} as const;
export const vistas = { ...listPeriods, ...vistasRapidas };
export type Vista = keyof typeof vistas;
export const vistaInicial: Vista = "todos";
const dayMs = 86_400_000;

export function vistaDe(raw: string): Vista {
  return Object.hasOwn(vistas, raw) ? raw as Vista : vistaInicial;
}

export function claveDia(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function sumarDias(date: Date, days: number) {
  return new Date(+date + days * dayMs);
}

/**
 * Filtro y orden de cada vista. Las que miran al futuro van en orden ascendente (lo más cercano primero).
 * Un viaje de varios días cuenta en cada día del rango: «Hoy» incluye los que están afuera.
 */
export function condicionVista(vista: Vista, hoy: Date): { where: Prisma.SpecialAgendaWhereInput; orden: "asc" | "desc" } {
  switch (vista) {
    // El estado administrativo no determina si pasó la fecha de regreso.
    case "pasados": return { where: { serviceDate: { lt: hoy }, OR: [{ endDate: null }, { endDate: { lt: hoy } }] }, orden: "desc" };
    case "hoy": return { where: whereVigenteEn(hoy), orden: "asc" };
    case "semana": return { where: whereSolapa(hoy, sumarDias(hoy, 7)), orden: "asc" };
    case "pendientes": return { where: { status: "PENDING" }, orden: "asc" };
    case "sinNave": return { where: { AND: [whereNoTerminado(hoy), { status: "CONFIRMED", assignments: { none: {} } }] }, orden: "asc" };
    case "realizados": return { where: { status: "COMPLETED" }, orden: "desc" };
    case "todos": return { where: {}, orden: "asc" };
    default: return { where: { AND: [whereNoTerminado(hoy), { status: { not: "CANCELLED" } }] }, orden: "asc" };
  }
}

const formatoDia = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const formatoMesLargo = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", month: "long", year: "numeric" });
const formatoMes = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", month: "short", year: "numeric" });

/** «mar 10 nov» (más el año cuando no es el de hoy). */
export function etiquetaFecha(date: Date, hoy: Date) {
  const base = formatoDia.format(date).replace(",", "").replace(".", "");
  return date.getUTCFullYear() === hoy.getUTCFullYear() ? base : `${base} ${date.getUTCFullYear()}`;
}

/** «Hoy», «Mañana» o «Ayer» cuando corresponde; si no, nada. */
export function etiquetaRelativa(date: Date, hoy: Date) {
  const diff = Math.round((+date - +hoy) / dayMs);
  return diff === 0 ? "Hoy" : diff === 1 ? "Mañana" : diff === -1 ? "Ayer" : "";
}

/** Encabezado de cada grupo de mes: «noviembre de 2026». */
export function etiquetaGrupo(date: Date) {
  return formatoMesLargo.format(date);
}

export function etiquetaMes(clave: string) {
  return formatoMes.format(new Date(clave + "-01T00:00:00Z")).replace(".", "");
}

/** Meses con viajes y cuántos tiene cada uno, en orden cronológico. Recibe los días ya agrupados por la base. */
export function mesesConViajes(dias: { serviceDate: Date; count: number }[]) {
  const conteo = new Map<string, number>();
  for (const dia of dias) {
    const clave = claveDia(dia.serviceDate).slice(0, 7);
    conteo.set(clave, (conteo.get(clave) ?? 0) + dia.count);
  }
  return [...conteo].sort(([a], [b]) => a.localeCompare(b)).map(([clave, count]) => ({ clave, count, label: etiquetaMes(clave) }));
}

export { rangoMes } from "@/lib/admin/monthly-calendar";

export type Tono = "normal" | "curso" | "ok" | "atencion" | "grave";

/** Qué tan urgente es la fila: lo que necesita acción se marca, lo que ya pasó no. */
export function tonoFila(trip: { status: string; serviceDate: Date; endDate?: Date | null; notes?: string | null }, tieneNave: boolean, hoy: Date): { tono: Tono; label: string } {
  const label = statuses[trip.status as keyof typeof statuses] ?? trip.status;
  // Un viaje que está afuera todavía no venció: cuenta el día de la vuelta.
  const futuro = +ultimoDia(trip) >= +hoy;
  if (trip.status === "CANCELLED") return { tono: "normal", label };
  if (trip.status === "COMPLETED") return { tono: "ok", label };
  // El pedido que dejó un pasajero en la web todavía no tiene precio: la oficina lo cotiza.
  if (trip.status === "PENDING" && esPedidoWeb({ notes: trip.notes ?? null })) {
    return futuro ? { tono: "atencion", label: "Pedido web · a cotizar" } : { tono: "grave", label: "Pedido web vencido" };
  }
  if (trip.status === "PENDING") return futuro ? { tono: "atencion", label } : { tono: "grave", label: "Pendiente vencido" };
  if (trip.status === "CONFIRMED") return futuro && !tieneNave ? { tono: "atencion", label: "Confirmado · sin nave" } : { tono: "curso", label };
  return { tono: "normal", label };
}

/** Los viajes que siguen en curso se muestran una sola vez, junto a los de hoy. */
export function fechaDeListado(trip: { serviceDate: Date; endDate?: Date | null }, hoy?: Date) {
  return hoy && trip.serviceDate < hoy && trip.endDate && trip.endDate >= hoy ? hoy : trip.serviceDate;
}

/** Agrupa las filas por mes conservando el orden en que llegaron. */
export function agruparPorMes<T extends { serviceDate: Date }>(items: T[], hoy?: Date) {
  const grupos: { clave: string; fecha: Date; items: T[] }[] = [];
  for (const item of items) {
    const fecha = fechaDeListado(item, hoy);
    const clave = claveDia(fecha).slice(0, 7);
    const ultimo = grupos.at(-1);
    if (ultimo?.clave === clave) ultimo.items.push(item);
    else grupos.push({ clave, fecha, items: [item] });
  }
  return grupos;
}
