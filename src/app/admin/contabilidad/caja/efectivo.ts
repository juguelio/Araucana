import { leerCobradores } from "./cobradores";
import { arqueoPorMedio, normalizarMedio } from "@/lib/accounting/caja";
import { createRangePeriod, enHoraArgentina } from "@/lib/accounting/period";
import { getAccountingReport } from "@/lib/accounting/service";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import type { AccountingPeriod } from "@/lib/accounting/types";

export const monedasEfectivo = ["ARS", "USD"] as const;
export type Efectivo = Record<typeof monedasEfectivo[number], number>;

export async function netoEfectivo(report: Pick<Awaited<ReturnType<typeof getAccountingReport>>, "incomes" | "expenses">): Promise<Efectivo> {
  const reservasEnEfectivo = report.incomes.filter(i => i.source === "reservation" && i.paymentStatus === "APPROVED" && normalizarMedio(i.method) === "CASH");
  const cobradores = await leerCobradores(reservasEnEfectivo.map(i => i.id));
  const oficina = report.incomes.filter(i => i.source !== "reservation" || cobradores.get(i.id)?.tipo !== "chofer");
  const neto = { ARS: 0, USD: 0 };
  for (const fila of arqueoPorMedio(oficina, report.expenses)) {
    if (fila.medio === "CASH" && (fila.currency === "ARS" || fila.currency === "USD")) neto[fila.currency] = fila.saldoCents;
  }
  return neto;
}

/** Lo que hay en el cajón: el último recuento más lo movido en efectivo desde ese instante. */
export async function efectivoEnCaja(periodo: AccountingPeriod, delDia: Efectivo) {
  const { from, to: hasta } = enHoraArgentina(periodo);
  const ultimos = await prisma.cashHandover.findMany({
    where: { closingId: { not: null }, createdAt: { lt: hasta }, OR: [{ cancelledAt: null }, { cancelledAt: { gte: hasta } }] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 2
  });
  // Ambas monedas se entregan y reciben juntas. El importe y el corte deben ser del mismo recuento.
  const ultimo = ultimos[0];
  const recuento = ultimo?.receivedAt && ultimo.receivedAt < hasta ? ultimo.receivedAt : ultimo?.createdAt ?? from;
  const movimientos = await prisma.cashMovement.groupBy({
    by: ["currency"], where: { register: "OFFICE", voidedAt: null, createdAt: { gte: recuento, lt: hasta } },
    _sum: { amountCents: true }
  });
  const manual = { ARS: 0, USD: 0 };
  for (const { currency, _sum } of movimientos) {
    if (currency === "ARS" || currency === "USD") manual[currency] = _sum.amountCents ?? 0;
  }
  if (!ultimos.length) return { estimado: { ARS: delDia.ARS + manual.ARS, USD: delDia.USD + manual.USD }, desde: null };
  const estimado: Efectivo = { ARS: 0, USD: 0 };
  for (const fila of ultimos) {
    if (fila.currency !== "ARS" && fila.currency !== "USD") continue;
    // Una entrega que todavía nadie recibió cuenta por lo declarado.
    estimado[fila.currency] = fila.receivedAt && fila.receivedAt < hasta ? fila.receivedCents ?? fila.sentCents : fila.sentCents;
  }
  // El reporte va por días UTC —la granularidad de Contabilidad— y después se recorta por instante.
  // Un cierre pasadas las 21:00 argentinas cae en otro día UTC: sin el recorte, lo cobrado entre esa
  // hora y el recuento se sumaría dos veces (una en el neto del rango y otra en el ajuste).
  const fin = new Date(hasta.getTime() - 1);
  const despues = await netoEfectivo(recortado(await getAccountingReport({
    period: createRangePeriod(recuento.toISOString().slice(0, 10), fin.toISOString().slice(0, 10)), cashView: "summary"
  }), recuento, hasta));
  for (const moneda of monedasEfectivo) estimado[moneda] += despues[moneda] + manual[moneda];
  return { estimado, desde: argentinaDateKey(recuento) };
}

function recortado<I extends { occurredAt: Date }, E extends { occurredAt: Date }>(report: { incomes: I[]; expenses: E[] }, desde: Date, hasta: Date) {
  const enRango = <T extends { occurredAt: Date }>(filas: T[]) => filas.filter(fila => fila.occurredAt >= desde && fila.occurredAt < hasta);
  return { incomes: enRango(report.incomes), expenses: enRango(report.expenses) };
}