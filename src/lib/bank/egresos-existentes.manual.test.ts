import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db/prisma";
import { reabrirMovimiento } from "./conciliar";
import { egresosDeLaBandeja, vincularEgreso } from "./egresos-existentes";

const tag = randomUUID();
const actor = { role: "ADMIN", name: tag };
const postedAt = new Date("2032-05-10T02:00:00Z"); // 9 de mayo en Argentina
const gasto = (monto: number, dia = "2032-05-09", currency = "ARS", voidedAt: Date | null = null) =>
  prisma.accountingEntry.create({ data: { category: "FUEL", amountCents: monto, currency, occurredAt: new Date(dia),
    vendor: tag, notes: "Combustible de la nave 171", method: "CARD", voidedAt } });
const banco = (amountCents: number, currency = "ARS") => prisma.bankTransaction.create({
  data: { externalId: randomUUID(), description: tag, postedAt, amountCents, currency }
});
const vincular = (transactionId: string, entryId: string) => vincularEgreso({ transactionId, entryId, actor });

describe.skipIf(process.env.DATABASE_URL_INTEGRACION !== "1")("vincular un débito a un egreso de Valen", () => {
  afterAll(async () => {
    await prisma.bankTransaction.deleteMany({ where: { description: tag } });
    await prisma.accountingEntry.deleteMany({ where: { vendor: tag } });
    await prisma.auditLog.deleteMany({ where: { actorName: tag } });
  });

  it("ofrece coincidencias disponibles por cercanía al día argentino y conserva el asiento al vincular y desvincular", async () => {
    const monto = 132_459;
    const m = await banco(-monto);
    const cercano = await gasto(monto);
    const anterior = await gasto(monto, "2032-04-28");
    const anulado = await gasto(monto, "2032-05-09", "ARS", postedAt);
    const usd = await gasto(monto, "2032-05-09", "USD");
    const otroImporte = await gasto(monto + 1);
    const generado = await gasto(monto);
    const usado = await banco(-monto);
    await prisma.bankTransaction.update({ where: { id: usado.id }, data: { status: "MATCHED", matchedKind: "ENTRY", matchedId: generado.id } });

    const antes = await egresosDeLaBandeja([m]);
    expect(antes.opciones.get(m.id)?.map(e => e.id)).toEqual([cercano.id, anterior.id]);
    for (const id of [anulado.id, usd.id, otroImporte.id, generado.id]) {
      await expect(vincular(m.id, id)).rejects.toThrow();
    }
    await expect(vincular((await banco(monto)).id, cercano.id)).rejects.toThrow();
    await vincular(m.id, cercano.id);
    const conciliado = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: m.id } });
    expect(conciliado).toMatchObject({ status: "MATCHED", matchedKind: "ENTRY_LINK", matchedId: cercano.id });
    expect((await egresosDeLaBandeja([conciliado])).vinculados.get(cercano.id)?.vendor).toBe(tag);
    expect(await prisma.accountingEntry.findUnique({ where: { id: cercano.id } })).toEqual(cercano);
    await expect(vincular(m.id, anterior.id)).rejects.toThrow();
    await reabrirMovimiento({transactionId: m.id, actor});
    expect(await prisma.accountingEntry.findUnique({ where: { id: cercano.id } })).toEqual(cercano);
    expect((await egresosDeLaBandeja([m])).opciones.get(m.id)?.map(e => e.id)).toContain(cercano.id);
    await vincular(m.id, anterior.id);
    expect(await prisma.auditLog.count({where:{ entity: "BANK_TRANSACTION", entityId: m.id, actorName: tag }})).toBe(3);
  });

  it("dos débitos simultáneos no pueden usar el mismo egreso", async () => {
    const e = await gasto(5_125);
    const movimientos = await Promise.all([banco(-5_125), banco(-5_125)]);
    const resultados = await Promise.allSettled(movimientos.map(m => vincular(m.id, e.id)));
    expect(resultados.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.bankTransaction.count({ where: { status: "MATCHED", matchedId: e.id } })).toBe(1);
  });

  it("dos egresos simultáneos no pueden usar el mismo débito", async () => {
    const m = await banco(-9_125);
    const egresos = await Promise.all([gasto(9_125), gasto(9_125)]);
    const resultados = await Promise.allSettled(egresos.map(e => vincular(m.id, e.id)));
    expect(resultados.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.auditLog.count({where:{ entityId: m.id, actorName: tag }})).toBe(1);
  });
});
