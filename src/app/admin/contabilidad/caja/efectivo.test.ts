import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ cashMovement: { groupBy: vi.fn() }, cashHandover: { findMany: vi.fn() } }));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("./cobradores", () => ({ leerCobradores: vi.fn(async () => new Map()) }));
vi.mock("@/lib/accounting/service", () => ({ getAccountingReport: vi.fn() }));
import { getAccountingReport } from "@/lib/accounting/service";
import { createDayPeriod } from "@/lib/accounting/period";
import { efectivoEnCaja } from "./efectivo";

const ingreso = (id: string, amountCents: number, occurredAt: string, currency = "ARS") =>
  ({ id, source: "special-trip", occurredAt: new Date(occurredAt), amountCents, currency, method: "CASH", paymentStatus: "APPROVED" });

const cierre = (over: Record<string, unknown>) => ({
  id: "h1", closingId: "c1", currency: "ARS", senderId: "u1", senderName: "Valen", recipientId: "u2", recipientName: "Iván",
  sentCents: 0, receivedCents: null, receivedAt: null, cancelledAt: null, createdAt: new Date("2026-12-14T01:20:00Z"), note: "", receivingNote: "", ...over
});

beforeEach(() => {
  vi.resetAllMocks();
  db.cashMovement.groupBy.mockResolvedValue([]);
  (getAccountingReport as any).mockResolvedValue({ incomes: [], expenses: [] });
});

describe("efectivoEnCaja", () => {
  it("sin cierres muestra el neto del día", async () => {
    db.cashHandover.findMany.mockResolvedValue([]);
    await expect(efectivoEnCaja(createDayPeriod("2026-12-13"), { ARS: 80000, USD: 0 }))
      .resolves.toEqual({ estimado: { ARS: 80000, USD: 0 }, desde: null });
    expect(getAccountingReport).not.toHaveBeenCalled();
  });

  it("un cierre a las 22:20 no cuenta dos veces lo cobrado antes del recuento", async () => {
    // Cierre 01:20Z del 14 = 22:20 del 13: contado 105.000, que ya incluye lo cobrado a las 22:00.
    db.cashHandover.findMany.mockResolvedValue([cierre({ sentCents: 10500000, receivedCents: 10500000, receivedAt: new Date("2026-12-14T01:30:00Z") })]);
    (getAccountingReport as any).mockResolvedValue({ incomes: [
      ingreso("a", 8000000, "2026-12-13T15:00:00Z"),
      ingreso("b", 2500000, "2026-12-14T01:00:00Z"),
      ingreso("c", 3000000, "2026-12-14T02:00:00Z")
    ], expenses: [] });
    const { estimado } = await efectivoEnCaja(createDayPeriod("2026-12-14"), { ARS: 0, USD: 0 });
    expect(estimado.ARS).toBe(13500000);
  });

  it.each([
    ["2026-12-15T18:42:11Z", 19145000], // ya se recontó: sólo se agrega el ingreso manual posterior
    ["2026-12-16T03:00:00Z", 19145000], // al cierre del día aún se parte de lo entregado
  ] as const)("aplica los cobros una sola vez con recepción en %s", async (cuando, esperado) => {
    const entrega = new Date("2026-12-15T17:26:54Z"), recepcion = new Date(cuando);
    const hasta = new Date("2026-12-16T03:00:00Z");
    db.cashHandover.findMany.mockResolvedValue([cierre({ createdAt: entrega, sentCents: 14545000,
      receivedCents: 18145000, receivedAt: recepcion })]);
    vi.mocked(getAccountingReport).mockResolvedValue({ incomes: [
      ingreso("ida", 1200000, "2026-12-15T18:33:03Z"), ingreso("vuelta", 2400000, "2026-12-15T18:33:12Z")
    ], expenses: [] } as unknown as Awaited<ReturnType<typeof getAccountingReport>>);
    db.cashMovement.groupBy.mockResolvedValue([{ currency: "ARS", _sum: { amountCents: 1000000 } }]);
    const { estimado } = await efectivoEnCaja(createDayPeriod("2026-12-15"), { ARS: 0, USD: 0 });
    expect(estimado.ARS).toBe(esperado);
    expect(db.cashMovement.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { register: "OFFICE", voidedAt: null, createdAt: { gte: recepcion < hasta ? recepcion : entrega, lt: hasta } }
    }));
  });

  it("una entrega que nadie recibió cuenta por lo declarado", async () => {
    db.cashHandover.findMany.mockResolvedValue([cierre({ sentCents: 5000000 })]);
    const { estimado } = await efectivoEnCaja(createDayPeriod("2026-12-14"), { ARS: 0, USD: 0 });
    expect(estimado.ARS).toBe(5000000);
  });

  it("separa pesos de dólares y descuenta los egresos posteriores", async () => {
    db.cashHandover.findMany.mockResolvedValue([
      cierre({ id: "h-usd", currency: "USD", sentCents: 5000, receivedCents: 4500, receivedAt: new Date("2026-12-14T01:30:00Z") }),
      cierre({ id: "h-ars", sentCents: 10000000, receivedCents: 10000000, receivedAt: new Date("2026-12-14T01:30:00Z") })
    ]);
    (getAccountingReport as any).mockResolvedValue({
      incomes: [ingreso("a", 2000000, "2026-12-14T02:00:00Z"), ingreso("b", 1000, "2026-12-14T03:00:00Z", "USD")],
      expenses: [{ id: "x", occurredAt: new Date("2026-12-14T04:00:00Z"), amountCents: 500000, currency: "ARS", method: "CASH", category: "OTHER" }]
    });
    const { estimado, desde } = await efectivoEnCaja(createDayPeriod("2026-12-14"), { ARS: 0, USD: 0 });
    expect(estimado).toEqual({ ARS: 11500000, USD: 5500 });
    expect(desde).toBe("2026-12-13");
  });
});

it("suma aportes y resta retiros desde el cierre hasta el fin del día argentino", async () => {
  const ultimo = cierre({ sentCents: 10580000 });
  db.cashHandover.findMany.mockResolvedValue([ultimo]);
  db.cashMovement.groupBy.mockResolvedValue([
    { currency: "ARS", _sum: { amountCents: -580000 } },
    { currency: "USD", _sum: { amountCents: 2000 } }
  ]);
  const resultado = await efectivoEnCaja(createDayPeriod("2026-12-14"), { ARS: 0, USD: 0 });
  expect(resultado.estimado).toEqual({ ARS: 10000000, USD: 2000 });
  expect(db.cashMovement.groupBy).toHaveBeenCalledWith(expect.objectContaining({
    where: { register: "OFFICE", voidedAt: null, createdAt: { gte: ultimo.createdAt, lt: new Date("2026-12-15T03:00:00Z") } }
  }));
});