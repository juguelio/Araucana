import { argentinaDateKey } from "@/lib/booking/admin-filters";
import type { AccountingExpenseRecord } from "./types";

/**
 * Cargas del reporte de combustible (YPF Ruta) como egresos del período.
 *
 * El reporte se importa a `FuelLoad` y hasta acá sólo se veía en la tarjeta «Combustible por nave»:
 * los egresos de Contabilidad, sus totales y el Excel de Reportes se armaban únicamente con
 * `AccountingEntry`, así que el gasoil del mes no entraba en «cuánto salió».
 *
 * El egreso se **deriva** en lectura, no se copia a `AccountingEntry`: si se escribiera una fila por
 * carga, la próxima importación del mismo reporte volvería a sumarla.
 */

export type CargaDeCombustible = {
  id: string;
  vehicleId: string | null;
  plate: string;
  occurredAt: Date;
  station: string | null;
  liters: number | { toString(): string };
  amountArs: number | { toString(): string };
  driverName: string | null;
  vehicle?: { id: string; name: string } | null;
};

const numero = (valor: number | { toString(): string }): number =>
  typeof valor === "number" ? valor : Number(valor.toString());

const litros = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

/** Argentina no tiene horario de verano: el huso es siempre −03. */
const DESFASE_ARGENTINO_MS = 3 * 60 * 60 * 1000;

/**
 * El reporte de YPF fecha las cargas en hora argentina, pero `occurredAt` es un instante: la carga
 * del 30/11 a las 22:30 se guarda como 01/12 01:30 UTC y caía en diciembre, con una fecha distinta a
 * la que muestra `/admin/naves/consumos`. Acá se pasa al día calendario argentino a medianoche UTC,
 * el mismo criterio que usa Chapelco para la fecha del servicio.
 */
export function diaCalendarioArgentino(instante: Date): Date {
  return new Date(`${argentinaDateKey(new Date(instante))}T00:00:00.000Z`);
}

/**
 * Instantes del período corridos al huso argentino, para consultar `FuelLoad`: el mes de
 * Contabilidad es UTC y la carga de las 22:30 del último día es de ese mes en el calendario del
 * cliente aunque su instante ya sea del siguiente.
 */
export function instantesEnHusoArgentino(period: { from: Date; to: Date }): { desde: Date; hasta: Date } {
  return {
    desde: new Date(period.from.getTime() + DESFASE_ARGENTINO_MS),
    hasta: new Date(period.to.getTime() + DESFASE_ARGENTINO_MS)
  };
}

/**
 * El mes (AAAA-MM, calendario argentino) de la última carga del reporte. Después de importarlo se
 * abre ESE mes en Contabilidad: el reporte suele ser del mes anterior y, si se vuelve al mes que se
 * estaba mirando, la pantalla queda sin las cargas recién subidas.
 */
export function mesDelReporteYpf(filas: readonly { occurredAt: Date }[]): string | null {
  if (!filas.length) return null;
  const ultima = filas.reduce((masNueva, fila) => (fila.occurredAt > masNueva.occurredAt ? fila : masNueva));
  return argentinaDateKey(ultima.occurredAt).slice(0, 7);
}

/**
 * El reporte de YPF que se muestra no es del mes que se está mirando.
 *
 * La pantalla cae al último reporte subido cuando el mes elegido no tiene cargas (para no decir «sin
 * combustible» si el cliente acaba de subir el de noviembre). Eso está bien, pero tiene que decirlo:
 * mostrar los $26 millones de noviembre dentro de diciembre, sin más que una etiqueta chica, hace
 * creer que el mes ya tiene egresos y que los totales están rotos.
 */
export function reporteDeOtroMes(mesDelReporte: string | null, mesVisto: string) {
  return Boolean(mesDelReporte) && mesDelReporte !== mesVisto;
}

/** Lo que el operador necesita para reconocer la carga sin abrirla: estación, litros, patente y chofer. */
export function notaDeCarga(carga: CargaDeCombustible): string {
  return [
    carga.station?.trim() || `Patente ${carga.plate}`,
    `${litros.format(numero(carga.liters))} L`,
    carga.plate,
    carga.driverName?.trim() ? `chofer ${carga.driverName.trim()}` : null
  ]
    .filter((parte): parte is string => Boolean(parte))
    .join(" · ");
}

export function cargasAEgresos(cargas: readonly CargaDeCombustible[]): AccountingExpenseRecord[] {
  return cargas.map((carga) => ({
    // El prefijo evita chocar con los ids de `AccountingEntry` en listas y claves de React.
    id: `ypf:${carga.id}`,
    category: "FUEL",
    amountCents: Math.round(numero(carga.amountArs) * 100),
    currency: "ARS",
    occurredAt: diaCalendarioArgentino(carga.occurredAt),
    salaryPeriod: null,
    // El reporte de YPF no dice con qué se pagó ni a quién: la carga viene de la tarjeta del cliente.
    vendor: null,
    method: null,
    notes: notaDeCarga(carga),
    vehicle: carga.vehicle ? { id: carga.vehicle.id, name: carga.vehicle.name } : null,
    user: null,
    source: "ypf",
    plate: carga.plate
  }));
}
