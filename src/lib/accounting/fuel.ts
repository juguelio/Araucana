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
    occurredAt: new Date(carga.occurredAt),
    salaryPeriod: null,
    notes: notaDeCarga(carga),
    vehicle: carga.vehicle ? { id: carga.vehicle.id, name: carga.vehicle.name } : null,
    user: null,
    source: "ypf",
    plate: carga.plate
  }));
}
