import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  audit: vi.fn()
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    reservation: { findMany: m.findMany, updateMany: m.updateMany },
    auditLog: { create: m.audit }
  }
}));

import { confirmarReservasPagadas } from "./reservation-cleanup";

/**
 * El sync diario confirma lo que ya está pago. No cancela: la cancelación es una decisión de la
 * oficina, con motivo y con nombre. Hasta el 7-dic el sync cancelaba las impagas de vuelos pasados
 * y el cliente lo reportó como reservas canceladas «sin justificación».
 */
describe("confirmarReservasPagadas", () => {
  const reserva = (id: string, pago: string) => ({ id, payment: { status: pago } });

  beforeEach(() => {
    m.findMany.mockReset();
    m.updateMany.mockReset().mockResolvedValue({ count: 0 });
    m.audit.mockReset();
  });

  it("confirma la reserva con el pago aprobado y deja la fila de auditoría como sistema", async () => {
    m.findMany.mockResolvedValue([{ ...reserva("pagada", "APPROVED"), code: "ARC-1", shortCode: "AAAA-1111" }]);

    const r = await confirmarReservasPagadas();

    expect(r).toEqual({ confirmadas: 1 });
    expect(m.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["pagada"] } },
      data: { status: "CONFIRMED" }
    });
    expect(m.audit.mock.calls.map(([row]) => [row.data.action, row.data.actorRole, row.data.entityLabel, row.data.changes.status.after])).toEqual([
      ["CONFIRM", "SYSTEM", "ARC-1", "CONFIRMED"]
    ]);
    expect(m.audit.mock.calls[0]?.[0].data.summary).toContain("AAAA-1111");
  });

  it("no cancela una reserva impaga: la decisión queda en la oficina", async () => {
    m.findMany.mockResolvedValue([{ ...reserva("impaga", "PENDING"), code: "ARC-2", shortCode: "BBBB-2222" }]);

    expect(await confirmarReservasPagadas()).toEqual({ confirmadas: 0 });
    expect(m.updateMany).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("no toca una reserva con el comprobante por validar", async () => {
    m.findMany.mockResolvedValue([{ ...reserva("a-validar", "PENDING"), code: "ARC-3", shortCode: "CCCC-3333" }]);

    expect(await confirmarReservasPagadas()).toEqual({ confirmadas: 0 });
    expect(m.updateMany).not.toHaveBeenCalled();
  });

  it("confirma varias de una sola vez", async () => {
    m.findMany.mockResolvedValue([
      { ...reserva("a", "APPROVED"), code: "ARC-A", shortCode: null },
      { ...reserva("b", "PENDING"), code: "ARC-B", shortCode: null },
      { ...reserva("c", "APPROVED"), code: "ARC-C", shortCode: null }
    ]);

    expect(await confirmarReservasPagadas()).toEqual({ confirmadas: 2 });
    expect(m.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a", "c"] } }, data: { status: "CONFIRMED" } });
  });

  it("no escribe nada si no hay nada que confirmar", async () => {
    m.findMany.mockResolvedValue([]);

    expect(await confirmarReservasPagadas()).toEqual({ confirmadas: 0 });
    expect(m.updateMany).not.toHaveBeenCalled();
  });
});
