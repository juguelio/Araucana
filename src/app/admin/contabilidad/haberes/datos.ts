import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { createMonthPeriod } from "@/lib/accounting/period";
import { revisarHaberes, sinMovimientos, type Registrado } from "@/lib/accounting/haberes";

export async function datosDelPeriodo(db: Prisma.TransactionClient, period: string, currency: string) {
  const { from, to } = createMonthPeriod(period);
  const [filas, adelantos, pagos] = await Promise.all([
    db.payrollSettlement.findMany({ where: { period, currency }, include: { employee: { select: { name: true, userId: true } } },
      orderBy: { employeeId: "asc" } }),
    db.driverAdvance.groupBy({ by: ["driverId"], where: { currency, voidedAt: null, occurredAt: { gte: from, lt: to } }, _sum: { amountCents: true } }),
    db.accountingEntry.groupBy({ by: ["userId"], where: { currency, voidedAt: null, salaryPeriod: period,
      category: { in: ["DRIVER_SALARY", "SECRETARY_SALARY"] } }, _sum: { amountCents: true } })
  ]);
  const movimientos = new Map<string, Registrado>();
  for (const a of adelantos) movimientos.set(a.driverId, { ...sinMovimientos, recordedAdvanceCents: a._sum.amountCents ?? 0 });
  for (const p of pagos) if (p.userId) movimientos.set(p.userId, { ...sinMovimientos, ...movimientos.get(p.userId), recordedPaymentCents: p._sum.amountCents ?? 0 });
  const revisadas = filas.map(f => {
    const actual = movimientos.get(f.employee.userId ?? "") ?? sinMovimientos;
    const cambio = !f.batchId && (actual.recordedAdvanceCents !== f.recordedAdvanceCents || actual.recordedPaymentCents !== f.recordedPaymentCents);
    return { ...f, ...(!f.batchId && actual), problema: cambio ? "Cambiaron los pagos o adelantos registrados. Revisá y guardá el recibo." : revisarHaberes(f) };
  });
  const borradores = revisadas.filter(f => !f.batchId);
  const version = createHash("sha256").update(JSON.stringify(borradores.map(f => [f.id, f.revision,
    f.recordedAdvanceCents, f.recordedPaymentCents, f.problema]))).digest("hex");
  return { filas: revisadas, movimientos, borradores, version };
}
