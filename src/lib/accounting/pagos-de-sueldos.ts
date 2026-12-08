import { prisma } from "@/lib/db/prisma";
import { SALARY_CATEGORIES, date, money, text, type ExportSheet } from "./export-rows";
import type { AccountingCategory, AccountingExpenseRecord, AccountingPeriod } from "./types";

/** La imputación salarial es mensual. Un rango parcial sólo tiene una lectura de caja. */
export function abarcaMesesCompletos({ from, to }: AccountingPeriod) {
  return from < to && from.getUTCDate() === 1 && to.getUTCDate() === 1;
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
