import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseAccountingEntryInput, updateAccountingEntry, voidAccountingEntry } from "@/lib/accounting/service";
import { prisma } from "@/lib/db/prisma";
import { conciliarCobro, conciliarEgreso, reabrirMovimiento } from "./conciliar";

const tag = randomUUID();
const actor = { role: "ADMIN", name: tag };
const postedAt = new Date("2031-05-06T12:00:00Z");
let passengerId: string;

function movimiento(amountCents: number, currency = "ARS") {
  return prisma.bankTransaction.create({ data: {
    externalId: randomUUID(), description: tag, postedAt, amountCents, currency
  } });
}

function reserva() {
  const code = randomUUID().toUpperCase();
  return prisma.reservation.create({ data: { code, shortCode: code, passengerId, totalCents: 10_000 } });
}

describe.skipIf(process.env.DATABASE_URL_INTEGRACION !== "1")("conciliación bancaria en base descartable", () => {
  beforeAll(async () => {
    const passenger = await prisma.passenger.create({ data: {
      firstName: "Prueba", lastName: tag, email: "prueba@example.test", phone: "0", documentType: "DNI", documentId: tag
    } });
    passengerId = passenger.id;
  });

  afterAll(async () => {
    await prisma.reservation.deleteMany({ where: { passengerId } });
    await prisma.passenger.delete({ where: { id: passengerId } });
    await prisma.specialTrip.deleteMany({ where: { client: tag } });
    await prisma.bankTransaction.deleteMany({ where: { description: tag } });
    await prisma.accountingEntry.deleteMany({ where: { notes: tag } });
    await prisma.auditLog.deleteMany({ where: { actorName: tag } });
  });

  it.each([4_000, 12_000])("mantiene pendiente un depósito de %i para una reserva de 10.000 centavos", async (importe) => {
    const r = await reserva();
    const m = await movimiento(importe);
    await expect(conciliarCobro({ code: r.code, transactionId: m.id, actor })).rejects.toThrow(/importe/i);
    expect(await prisma.bankTransaction.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ status: "NEW" });
    expect(await prisma.payment.findUnique({ where: { reservationId: r.id } })).toBeNull();
  });

  it("conserva el importe, fecha y medio de un pago parcial anterior", async () => {
    const r = await reserva();
    const m = await movimiento(6_000);
    const pago = await prisma.payment.create({ data: { reservationId: r.id, status: "APPROVED",
      amountCents: 4_000, provider: "MANUAL", method: "CASH", approvedAt: postedAt } });
    await expect(conciliarCobro({ code: r.code, transactionId: m.id, actor })).rejects.toThrow(/parcial/i);
    expect(await prisma.payment.findUnique({ where: { id: pago.id } })).toEqual(pago);
  });

  it("registra el depósito exacto una vez con la fecha bancaria", async () => {
    const r = await reserva();
    const m = await movimiento(10_000);
    const input = { code: r.code, transactionId: m.id, actor };
    await conciliarCobro(input);
    await expect(conciliarCobro(input)).rejects.toThrow();
    await expect(reabrirMovimiento({ transactionId: m.id, actor })).rejects.toThrow(/pago aprobado/i);
    expect(await prisma.payment.findUnique({ where: { reservationId: r.id } })).toMatchObject({
      amountCents: m.amountCents, currency: m.currency, approvedAt: m.postedAt, status: "APPROVED"
    });
  });

  it("respeta un mes cerrado incluso en las últimas horas del mes argentino", async () => {
    const cierre = await prisma.accountingPeriodClose.create({ data: { period: "2031-04", closedAt: postedAt } });
    try {
      const r = await reserva();
      const m = await movimiento(10_000);
      await prisma.bankTransaction.update({ where: { id: m.id }, data: { postedAt: new Date("2031-05-01T01:00:00Z") } });
      await expect(conciliarCobro({ code: r.code, transactionId: m.id, actor })).rejects.toThrow(/cerrado/i);
      expect(await prisma.payment.findUnique({ where: { reservationId: r.id } })).toBeNull();
      const debito = await movimiento(-1_000);
      await prisma.bankTransaction.update({ where: { id: debito.id }, data: { postedAt: new Date("2031-04-15T12:00:00Z") } });
      await expect(conciliarEgreso({ transactionId: debito.id, category: "FUEL", actor })).rejects.toThrow(/cerrado/i);
      expect(await prisma.bankTransaction.findUnique({ where: { id: debito.id } })).toMatchObject({ status: "NEW" });
    } finally {
      await prisma.accountingPeriodClose.delete({ where: { id: cierre.id } });
    }
  });

  it("un depósito parcial de viaje especial se puede conciliar una sola vez", async () => {
    const viaje = await prisma.specialTrip.create({ data: {
      client: tag, serviceDate: postedAt, status: "COMPLETED", billingMode: "FIXED", currency: "ARS",
      totalCents: 50_000, destinationSearch: "Neuquén", legs: [], payments: []
    } });
    const m = await movimiento(10_000);
    const input = { code: `viaje:${viaje.id}`, transactionId: m.id, actor };
    const intentos = await Promise.allSettled([conciliarCobro(input), conciliarCobro(input)]);
    expect(intentos.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const resultado = await prisma.specialTrip.findUniqueOrThrow({ where: { id: viaje.id } });
    expect(resultado.payments).toHaveLength(1);
    await expect(reabrirMovimiento({ transactionId: m.id, actor })).rejects.toThrow(/viaje especial/i);
  });

  it("dos intentos simultáneos de conciliar un débito USD generan un solo egreso en USD", async () => {
    const m = await movimiento(-12_345, "USD");
    const input = { transactionId: m.id, category: "FUEL", actor };
    const resultados = await Promise.allSettled([conciliarEgreso(input), conciliarEgreso(input)]);
    expect(resultados.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const banco = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: m.id } });
    const gastos = await prisma.accountingEntry.findMany({ where: { notes: tag } });
    expect(gastos).toHaveLength(1);
    expect(gastos[0]).toMatchObject({ id: banco.matchedId, amountCents: 12_345, currency: "USD" });
    await expect(reabrirMovimiento({ transactionId: m.id, actor })).rejects.toThrow(/egreso/i);
    const editado = await updateAccountingEntry(gastos[0].id, parseAccountingEntryInput({
      category: "FUEL", amount: "123,45", occurredAt: "2031-05-06", vendor: "Prueba"
    }), actor);
    expect(editado.currency).toBe("USD");
    await voidAccountingEntry(editado.id, "Reclasificación", actor);
    await reabrirMovimiento({ transactionId: m.id, actor });
    expect(await prisma.bankTransaction.findUnique({ where: { id: m.id } })).toMatchObject({ status: "NEW" });
  });
});
