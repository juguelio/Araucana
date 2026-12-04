/**
 * Consumos de la flota de un mes (4-dic): lo que necesita la pantalla «Consumos de combustible» para
 * contestar cuánto se gastó, en qué naves y qué carga hay que revisar.
 *
 * Antes la pantalla sumaba todas las cargas de la historia (un número que no dice nada) y listaba las
 * últimas 25. El reporte de YPF Ruta es mensual: acá todo se mira por mes argentino.
 *
 * Puro: recibe cargas y servicios ya leídos.
 */
import type { ServicioDeJornada } from "@/lib/operations/jornada";

const DESFASE = "-03:00";
const aNumero = (valor: number | { toString(): string }) => (typeof valor === "number" ? valor : Number(valor.toString()));

/** `YYYY-MM` válido, o null. */
export function leerMes(valor: string | undefined | null): string | null {
  return valor && /^\d{4}-(0[1-9]|1[0-2])$/.test(valor) ? valor : null;
}

export function mesVecino(mes: string, delta: number): string {
  const [anio, numero] = mes.split("-").map(Number);
  const fecha = new Date(Date.UTC(anio, numero - 1 + delta, 1));
  return fecha.toISOString().slice(0, 7);
}

/** El mes argentino como instantes [desde, hasta), para consultar `FuelLoad.occurredAt`. */
export function rangoDelMes(mes: string): { desde: Date; hasta: Date } {
  return { desde: new Date(`${mes}-01T00:00:00${DESFASE}`), hasta: new Date(`${mesVecino(mes, 1)}-01T00:00:00${DESFASE}`) };
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «noviembre de 2026». */
export const nombreDelMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;

/** El día argentino (`YYYY-MM-DD`) de un instante. Argentina no tiene horario de verano. */
export const diaArgentino = (instante: Date) => new Date(instante.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

export type CargaResumible = { liters: number | { toString(): string }; amountArs: number | { toString(): string } };
export type Resumen = { cargas: number; litros: number; importe: number; precioPorLitro: number | null };

export function resumir(cargas: readonly CargaResumible[]): Resumen {
  const litros = cargas.reduce((total, c) => total + aNumero(c.liters), 0);
  const importe = cargas.reduce((total, c) => total + aNumero(c.amountArs), 0);
  return { cargas: cargas.length, litros, importe, precioPorLitro: litros > 0 ? importe / litros : null };
}

/** «+12 % vs. octubre», «igual que octubre» o null si no hay con qué comparar. */
export function comparacion(actual: number, anterior: number, mesAnterior: string): string | null {
  if (!anterior) return null;
  const cambio = Math.round(((actual - anterior) / anterior) * 100);
  const mes = MESES[Number(mesAnterior.slice(5, 7)) - 1];
  return cambio === 0 ? `igual que ${mes}` : `${cambio > 0 ? "+" : "−"}${Math.abs(cambio)} % vs. ${mes}`;
}

/** Litros cada 100 km: la medida con la que se compara el consumo de una nave. */
export const litrosCada100 = (litros: number, km: number | null) => (km && km > 0 ? (litros / km) * 100 : null);

/**
 * Qué naves manejó ese chofer ese día, según la Jornada. Sirve para las cargas que YPF identifica por
 * DNI del chofer en vez de patente: si ese día manejó una sola nave, es casi seguro esa. Si manejó dos
 * o ninguna, no se adivina (la pantalla dice por qué).
 */
export function navesDelChoferEseDia(servicios: readonly ServicioDeJornada[], choferId: string, dia: string): string[] {
  const naves = new Set<string>();
  for (const servicio of servicios) {
    // Un escolar sin horario viene del día que se pidió: cuenta igual.
    const toca = servicio.sinHorario || (diaArgentino(new Date(servicio.desde)) <= dia && dia <= diaArgentino(new Date(servicio.hasta)));
    if (!toca) continue;
    for (const unidad of servicio.unidades) {
      if (unidad.driverId === choferId || unidad.coDriverId === choferId) naves.add(unidad.vehicleId);
    }
  }
  return [...naves];
}
