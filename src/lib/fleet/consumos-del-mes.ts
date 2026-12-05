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
import { claveDeNave } from "./consumo-por-nave";
import { MINIMO_EN_SERIE, cercaDeLaReferencia, mejorSerie } from "./kilometraje";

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

export type CargaParaConsumo100 = {
  vehicleId: string | null;
  plate: string;
  occurredAt: Date;
  liters: number | { toString(): string };
  odometerKm: number | null;
};

/**
 * Litros cada 100 km por nave, medidos **entre cargas encadenadas** de la serie creíble del odómetro.
 *
 * Dos cosas que la cuenta simple (litros del mes ÷ km del mes) hace mal:
 * - los litros de la primera carga se gastaron antes del tramo medido: contarlos suma consumo sin km;
 * - una lectura fuera de la serie (el playero tipea `1000` en una unidad de 300.000 km) mete un salto
 *   enorme en el km y falsea el consumo de toda la nave.
 *
 * Por eso se toman los tramos de `mejorSerie` —la misma regla que usa el km del reporte— y el consumo
 * es la suma de los litros de cada tramo sobre los km de esos tramos. Sin serie creíble, la nave queda
 * sin dato (la pantalla muestra «—»), que es más útil que un número inventado.
 */
export function consumosCada100(cargas: readonly CargaParaConsumo100[], referencias?: ReadonlyMap<string, number>): Map<string, number> {
  const grupos = new Map<string, Array<{ km: number; at: Date; liters: number }>>();
  for (const carga of cargas) {
    if (typeof carga.odometerKm !== "number" || !Number.isFinite(carga.odometerKm) || carga.odometerKm <= 0) continue;
    const clave = claveDeNave(carga);
    // Lejos del km creíble de la nave al cierre del mes es un km mal tipeado (ver `cercaDeLaReferencia`).
    if (!cercaDeLaReferencia(carga.odometerKm, referencias?.get(clave))) continue;
    const lecturas = grupos.get(clave) ?? [];
    lecturas.push({ km: carga.odometerKm, at: new Date(carga.occurredAt), liters: aNumero(carga.liters) });
    grupos.set(clave, lecturas);
  }

  const salida = new Map<string, number>();
  for (const [clave, lecturas] of grupos) {
    const serie = mejorSerie(lecturas) as Array<{ km: number; at: Date; liters: number }>;
    if (serie.length < MINIMO_EN_SERIE) continue;
    const km = serie[serie.length - 1].km - serie[0].km;
    const litrosDeLosTramos = serie.slice(1).reduce((total, lectura) => total + lectura.liters, 0);
    if (km > 0 && litrosDeLosTramos > 0) salida.set(clave, Number(((litrosDeLosTramos / km) * 100).toFixed(1)));
  }
  return salida;
}

/** Ventana [desde, hasta) del día argentino, en ms. */
function ventanaDelDia(dia: string): { desde: number; hasta: number } {
  const desde = Date.parse(`${dia}T00:00:00${DESFASE}`);
  return { desde, hasta: desde + 24 * 3_600_000 };
}

/**
 * Qué naves manejó ese chofer ese día, según la Jornada. Sirve para las cargas que YPF identifica por
 * DNI del chofer en vez de patente: si ese día manejó una sola nave, es casi seguro esa. Si manejó dos
 * o ninguna, no se adivina (la pantalla dice por qué).
 */
export function navesDelChoferEseDia(servicios: readonly ServicioDeJornada[], choferId: string, dia: string): string[] {
  const naves = new Set<string>();
  const ventana = ventanaDelDia(dia);
  for (const servicio of servicios) {
    // Un escolar sin horario viene del día que se pidió: cuenta igual.
    const toca = servicio.sinHorario || (diaArgentino(new Date(servicio.desde)) <= dia && dia <= diaArgentino(new Date(servicio.hasta)));
    if (!toca) continue;
    // Un viaje de varios días trae TODAS sus asignaciones en `unidades`: el chofer que maneja sólo el
    // día 2 aparecía manejando el día 1 y se preseleccionaba la nave equivocada. Con `turnosDeNave` se
    // mira el turno de cada uno, no la ventana del viaje entero.
    const asignaciones = servicio.turnosDeNave?.length
      ? servicio.turnosDeNave.filter((turno) => turno.hasta > ventana.desde && turno.desde < ventana.hasta)
      : servicio.unidades;
    for (const unidad of asignaciones) {
      if (unidad.driverId === choferId || unidad.coDriverId === choferId) naves.add(unidad.vehicleId);
    }
  }
  return [...naves];
}
