import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { createMonthPeriod } from "./period";

export async function saldoSalarial(userId: string, mes: string, db: Prisma.TransactionClient = prisma) {
  if (!userId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Error("Elegí la persona y el mes salarial.");
  const persona = await db.user.findFirstOrThrow({
    where: { id: userId, role: { in: ["DRIVER", "SECRETARY"] } },
    select: { monthlySalaryCents: true, salaryCurrency: true, isActive: true }
  });
  const moneda = persona.salaryCurrency || "ARS";
  const { from, to } = createMonthPeriod(mes);
  const [pagos, adelantos] = await Promise.all([
    db.accountingEntry.aggregate({
      where: { userId, salaryPeriod: mes, currency: moneda, voidedAt: null, category: { in: ["DRIVER_SALARY", "SECRETARY_SALARY"] } },
      _sum: { amountCents: true }
    }),
    db.driverAdvance.aggregate({
      where: { driverId: userId, currency: moneda, voidedAt: null, occurredAt: { gte: from, lt: to } },
      _sum: { amountCents: true }
    })
  ]);
  const sueldo = persona.monthlySalaryCents || null;
  const pagado = pagos._sum.amountCents ?? 0;
  const adelantado = adelantos._sum.amountCents ?? 0;
  return {
    sueldo, moneda, pagado, adelantado, activo: persona.isActive,
    pendiente: sueldo === null ? null : Math.max(0, sueldo - pagado - adelantado),
    version: JSON.stringify([userId, mes, sueldo, moneda, pagado, adelantado])
  };
}

export type SaldoSalarial = Awaited<ReturnType<typeof saldoSalarial>>;
