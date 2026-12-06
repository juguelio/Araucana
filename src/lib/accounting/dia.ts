import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { getAccountingReport, buildAccountingReport } from "./service";
import type { AccountingExpenseRecord, AccountingIncomeItem, AccountingPeriod, AccountingReport } from "./types";

/**
 * Contabilidad con vista diaria (6-dic).
 *
 * El módulo trabaja por mes UTC: sirve para cerrar, pero no para responder «¿qué se movió hoy?», que es
 * lo que se pregunta a diario. El día se arma con el **calendario argentino**, no con el UTC, porque a
 * la escala de un día el huso cambia la respuesta: un cobro aprobado a las 22:30 del 6 es del 6 para el
 * cliente, aunque en UTC sea el 7 a la 01:30.
 *
 * Las tres fuentes guardan la fecha distinto y por eso se leen distinto:
 * - `Payment.approvedAt` es un instante real → se pasa a día argentino.
 * - `AccountingEntry.occurredAt`, los cobros de viajes especiales y las cargas de YPF se guardan como
 *   fecha a las 00:00 UTC del día elegido (las cargas, normalizadas con `diaCalendarioArgentino`) → ya
 *   están en el calendario del cliente y se leen tal cual, sin volver a restar el huso.
 *
 * La consulta se hace con un día de holgura a cada lado y después se filtra por la fecha del
 * movimiento: así ningún movimiento cambia de día por el huso ni por cómo se guardó.
 */

const DIA_MS = 24 * 60 * 60 * 1000;
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Una fecha `AAAA-MM-DD` que existe de verdad (rechaza 2026-02-31). */
export function esFechaDeCalendario(fecha: string | undefined | null): fecha is string {
  if (!fecha || !FECHA_RE.test(fecha)) return false;
  const instante = new Date(`${fecha}T00:00:00.000Z`);
  return !Number.isNaN(instante.getTime()) && instante.toISOString().slice(0, 10) === fecha;
}

/** La fecha pedida en la URL o, si no es válida, hoy. */
export function fechaDeLaUrl(valor: string | undefined | null, hoy: string): string {
  return esFechaDeCalendario(valor) ? valor : hoy;
}

/** El día como fecha a las 00:00 UTC: el formato en que se guardan egresos y cobros de viaje. */
export function periodoDelDia(fecha: string): AccountingPeriod {
  const desde = new Date(`${fecha}T00:00:00.000Z`);
  return { from: desde, to: new Date(desde.getTime() + DIA_MS), label: fecha };
}

/** La consulta real: un día de holgura a cada lado, para no perder nada antes de filtrar. */
export function periodoDeConsulta(fecha: string): AccountingPeriod {
  const desde = new Date(`${fecha}T00:00:00.000Z`);
  return { from: new Date(desde.getTime() - DIA_MS), to: new Date(desde.getTime() + 2 * DIA_MS), label: fecha };
}

/** La fecha con la que el cliente reconoce un ingreso: la reserva es un instante, el cobro de viaje una fecha. */
export function fechaDeIngreso(ingreso: Pick<AccountingIncomeItem, "source" | "occurredAt">): string {
  const instante = new Date(ingreso.occurredAt);
  return ingreso.source === "reservation" ? argentinaDateKey(instante) : instante.toISOString().slice(0, 10);
}

/** La fecha con la que el cliente reconoce un egreso (a mano o del reporte de YPF). */
export function fechaDeEgreso(egreso: Pick<AccountingExpenseRecord, "occurredAt">): string {
  return new Date(egreso.occurredAt).toISOString().slice(0, 10);
}

/**
 * El informe del día: se queda con los movimientos cuya fecha es la pedida y los vuelve a agrupar con
 * el mismo armador del mes, así los totales, las categorías y el saldo salen de la misma cuenta.
 */
export function movimientosDelDia(
  report: Pick<AccountingReport, "incomes" | "expenses">,
  fecha: string
): AccountingReport {
  const incomes = report.incomes.filter((ingreso) => fechaDeIngreso(ingreso) === fecha);
  const expenses = report.expenses.filter((egreso) => fechaDeEgreso(egreso) === fecha);
  // Sin período: las dos listas ya vienen filtradas y el armador sólo tiene que sumar y agrupar.
  return buildAccountingReport({ reservations: [], tripPayments: incomes, expenses });
}

/** El informe del día contra la base. */
export async function getAccountingDay(fecha: string): Promise<AccountingReport> {
  const report = await getAccountingReport({ period: periodoDeConsulta(fecha) });
  return movimientosDelDia(report, fecha);
}

/** El día de antes (−1) o de después (+1), sin saltos de mes ni de año. */
export function diaVecino(fecha: string, dias: number): string {
  const desde = new Date(`${fecha}T00:00:00.000Z`);
  return new Date(desde.getTime() + dias * DIA_MS).toISOString().slice(0, 10);
}

/** «domingo 6 de diciembre» — el encabezado del día. */
export function etiquetaDelDia(fecha: string): string {
  return new Intl.DateTimeFormat("es-AR", {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC"
  }).format(new Date(`${fecha}T12:00:00.000Z`));
}
