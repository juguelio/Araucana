import { prisma } from "@/lib/db/prisma";
import { SALARY_CATEGORIES, date, money, text, type ExportSheet } from "./export-rows";
import type { AccountingCategory, AccountingExpenseRecord, AccountingPeriod } from "./types";

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
];

const DIA_MS = 24 * 60 * 60 * 1000;

function inicioDelMesUtc(fecha: Date) {
  return Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), 1);
}

function fechaCorta(fecha: Date) {
  const dia = String(fecha.getUTCDate()).padStart(2, "0");
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  return `${dia}/${mes}/${fecha.getUTCFullYear()}`;
}

export type EvaluacionPeriodoSalarial =
  | { completo: true }
  | { completo: false; motivo: string };

/**
 * Si el período son meses enteros, y si no, **por qué**.
 *
 * La versión anterior miraba sólo `getUTCDate() === 1`: aceptaba un período que empezaba el 1 a
 * mediodía (y generaba la hoja con medio día de menos) y, al revés, si `to` venía en el último día
 * del mes —un fin inclusivo— devolvía `false` y **la hoja desaparecía del paquete sin ningún aviso**.
 * El contador recibía un Excel más corto y no se enteraba. Por eso ahora la comparación es contra el
 * primer instante del mes en UTC y, cuando no cierra, se explica con fechas.
 */
export function evaluarPeriodoSalarial({ from, to }: AccountingPeriod): EvaluacionPeriodoSalarial {
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return { completo: false, motivo: "El período tiene fechas inválidas." };
  }
  if (!(from < to)) {
    return { completo: false, motivo: "El período está vacío: no hay meses que cubrir." };
  }
  if (from.getTime() !== inicioDelMesUtc(from)) {
    return {
      completo: false,
      motivo: `El período empieza el ${fechaCorta(from)} y no el primer día del mes. La hoja de sueldos sólo se arma con meses enteros: desde el 01/${String(from.getUTCMonth() + 1).padStart(2, "0")}/${from.getUTCFullYear()}.`
    };
  }
  if (to.getTime() !== inicioDelMesUtc(to)) {
    // El mes al que pertenece `to`, y su corte correcto: el primer día del mes siguiente.
    const mes = to.getUTCMonth();
    const ultimoDiaDelMes = new Date(Date.UTC(to.getUTCFullYear(), mes + 1, 1) - DIA_MS).getUTCDate();
    const esFinDeMes = to.getUTCDate() === ultimoDiaDelMes ? " (parece un fin de mes inclusivo)" : "";
    const corte = new Date(Date.UTC(to.getUTCFullYear(), mes + 1, 1));
    return {
      completo: false,
      motivo: `El período termina el ${fechaCorta(to)}${esFinDeMes}. El fin del período es exclusivo: para cubrir ${MESES[mes]} ${to.getUTCFullYear()} el corte tiene que ser el ${fechaCorta(corte)}.`
    };
  }
  return { completo: true };
}

/** La imputación salarial es mensual. Un rango parcial sólo tiene una lectura de caja. */
export function abarcaMesesCompletos(period: AccountingPeriod) {
  return evaluarPeriodoSalarial(period).completo;
}

/**
 * Hoja que dice por qué el paquete no trae sueldos. Antes se omitía en silencio y el contador
 * recibía un Excel incompleto sin saberlo.
 */
export function avisoPeriodoSalarial(period: AccountingPeriod): ExportSheet | null {
  const evaluacion = evaluarPeriodoSalarial(period);
  if (evaluacion.completo) return null;
  return {
    name: "Sueldos (aviso)",
    header: ["Aviso"],
    widths: [120],
    rightColumns: [],
    rows: [[text(evaluacion.motivo)], [text("La hoja «Pagos por período» se agrega solo con meses completos.")]]
  };
}

export function pagosDelPeriodoSalarial(period: AccountingPeriod, vehicleId?: string) {
  return prisma.accountingEntry.findMany({
    where: {
      category: { in: SALARY_CATEGORIES }, voidedAt: null, vehicleId,
      salaryPeriod: { gte: period.from.toISOString().slice(0, 7), lt: period.to.toISOString().slice(0, 7) }
    },
    select: {
      id: true, occurredAt: true, salaryPeriod: true, userId: true, amountCents: true, currency: true,
      user: { select: { id: true, name: true, email: true } }
    },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }]
  });
}

export function cajaDeSueldos(egresos: AccountingExpenseRecord[]) {
  const porMoneda = new Map<string, { pagos: number; adelantos: number }>();
  for (const egreso of egresos) {
    const adelanto = egreso.category === "DRIVER_ADVANCE";
    if (!adelanto && !SALARY_CATEGORIES.includes(egreso.category as AccountingCategory)) continue;
    const total = porMoneda.get(egreso.currency) ?? { pagos: 0, adelantos: 0 };
    if (adelanto) total.adelantos += egreso.amountCents;
    else total.pagos += egreso.amountCents;
    porMoneda.set(egreso.currency, total);
  }
  return [...porMoneda].sort(([a], [b]) => a.localeCompare(b));
}

type Movimiento = Pick<AccountingExpenseRecord, "occurredAt" | "amountCents" | "currency" | "salaryPeriod"> & {
  user: { name: string | null; email: string } | null;
};

export function hojaPagosPorPeriodo(pagos: Movimiento[], egresos: AccountingExpenseRecord[]): ExportSheet {
  const adelantos = egresos.filter((e) => e.category === "DRIVER_ADVANCE");
  const filas = [
    ...pagos.map((mov) => ({ mov, periodo: mov.salaryPeriod, tipo: "Pago" })),
    ...adelantos.map((mov) => ({ mov, periodo: mov.occurredAt.toISOString().slice(0, 7), tipo: "Adelanto" }))
  ].sort((a, b) => a.mov.occurredAt.getTime() - b.mov.occurredAt.getTime());
  return {
    name: "Pagos por período",
    header: ["Mes salarial", "Fecha de pago", "Persona", "Concepto", "Importe", "Moneda"],
    widths: [18, 18, 32, 16, 18, 12], rightColumns: [4],
    rows: filas.map(({ mov, periodo, tipo }) => [
      text(periodo), date(mov.occurredAt), text(mov.user?.name || mov.user?.email || "Sin usuario"),
      text(tipo), money(mov.amountCents), text(mov.currency)
    ])
  };
}
