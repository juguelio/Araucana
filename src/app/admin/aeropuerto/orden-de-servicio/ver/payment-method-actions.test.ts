import { beforeEach, describe, expect, it, vi } from "vitest";
import { crearTokenDeOrden } from "@/lib/airport/service-order-link";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), find: vi.fn(), upsert: vi.fn(), update: vi.fn(), audit: vi.fn(), blocks: vi.fn() }));
vi.mock("@/lib/auth/admin", () => ({ getCurrentReservationsUserOrRedirect: mocks.auth }));
vi.mock("@/lib/airport/service-order-data", () => ({ getAirportServiceOrderBlocks: mocks.blocks }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db/prisma", () => {
  const tx = { reservation: { findFirst: mocks.find }, payment: { upsert: mocks.upsert, update: mocks.update }, auditLog: { create: mocks.audit } };
  return { prisma: { $transaction: (work: (client: typeof tx) => Promise<unknown>) => work(tx) } };
});
import { guardarFormaDePagoAction } from "./payment-method-actions";

const date = "2031-03-14";
const input = { destino: { date, code: "ARA-123" }, operation: "register" as const, method: "Efectivo" as const, amountCents: 123456, currency: "ARS" };
const reserva = { id: "r1", code: "ARA-123", status: "CONFIRMED", totalCents: input.amountCents, currency: "ARS" };
const manual = { method: "Efectivo", provider: "MANUAL", status: "APPROVED", amountCents: input.amountCents, currency: "ARS" };
function enlace(collectionDriver?: string) {
  return { token: crearTokenDeOrden({ date, flight: "f1", vehicle: "a1", collectionDriver, exp: Date.now() / 1000 + 300 }), reservationId: reserva.id };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AUTH_JWT_SECRET", "secreto-para-probar-la-orden-de-servicio");
  mocks.auth.mockResolvedValue({ id: "secre", role: "SECRETARY" });
  mocks.find.mockResolvedValue({ ...reserva, payment: null });
  mocks.blocks.mockResolvedValue({ blocks: [{ flightIds: ["f1"], vehicle: { assignmentId: "a1", driverId: "d1" },
    passengers: [{ reservationId: "r1", amountCents: input.amountCents }] }] });
});

describe("cobros desde la orden", () => {
  it.each(["Efectivo", "Transferencia", "Tarjeta"] as const)("registra y audita el cobro desde el panel mediante %s", async method => {
    expect(await guardarFormaDePagoAction({ ...input, method })).toEqual({ ok: "Cobro registrado." });
    const data = { amountCents: input.amountCents, currency: "ARS", appliedCents: null, approvedAt: expect.any(Date), method, status: "APPROVED" };
    expect(mocks.upsert).toHaveBeenCalledWith({ where: { reservationId: "r1" }, update: data,
      create: { ...data, reservationId: "r1", provider: "MANUAL" } });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "PAYMENT_REGISTERED", actorId: "secre" }) }));
  });
  it("rechaza tarjeta desde el enlace del chofer y un cobro sin forma de pago desde el panel", async () => {
    expect(await guardarFormaDePagoAction({ ...input, destino: enlace("d1"), method: "Tarjeta" })).toHaveProperty("error");
    expect(await guardarFormaDePagoAction({ ...input, method: "" })).toHaveProperty("error");
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("acredita un método anotado antes y permite repetir el registro sin duplicarlo", async () => {
    mocks.find.mockResolvedValueOnce({ ...reserva, payment: { ...manual, status: "PENDING" } })
      .mockResolvedValueOnce({ ...reserva, payment: manual });
    await guardarFormaDePagoAction(input);
    expect(await guardarFormaDePagoAction(input)).toHaveProperty("ok");
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });
  it("sólo edita el método si el personal pidió corregir un pago aprobado", async () => {
    mocks.find.mockResolvedValue({ ...reserva, payment: manual });
    expect(await guardarFormaDePagoAction({ ...input, method: "Transferencia" })).toHaveProperty("error");
    expect(await guardarFormaDePagoAction({ ...input, operation: "edit", previousMethod: "Efectivo", method: "Transferencia" })).toHaveProperty("ok");
    expect(mocks.update).toHaveBeenCalledWith({ where: { reservationId: "r1" }, data: { method: "Transferencia" } });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("no pisa una corrección hecha en otra PC", async () => {
    mocks.find.mockResolvedValue({ ...reserva, payment: { ...manual, method: "Tarjeta" } });
    const result = await guardarFormaDePagoAction({ ...input, operation: "edit", previousMethod: "Efectivo" });
    expect(result.error).toContain("otra sesión");
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it.each([null, { ...reserva, totalCents: 0 }, { ...reserva, totalCents: 5 }, { ...reserva, currency: "USD" },
    { ...reserva, payment: { ...manual, provider: "DISABILITY_DOCUMENT" } }])("rechaza cobros que no corresponden", async row => {
    mocks.find.mockResolvedValue(row);
    expect(await guardarFormaDePagoAction(input)).toHaveProperty("error");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("el cobro desde el panel requiere una sesión", async () => {
    mocks.auth.mockRejectedValue(new Error("No autorizado"));
    await expect(guardarFormaDePagoAction(input)).rejects.toThrow("No autorizado");
    expect(mocks.find).not.toHaveBeenCalled();
  });
  it("el enlace habilitado sólo puede registrar el cobro de su pasajero", async () => {
    const destino = enlace("d1");
    expect(await guardarFormaDePagoAction({ ...input, destino })).toEqual({ ok: "Cobro registrado." });
    expect(mocks.audit.mock.calls[0][0].data.actorId).toBe("d1");
    for (const otro of [enlace(), enlace("d2"), { ...destino, reservationId: "r2" }, { ...destino, token: "inválido" }]) {
      expect(await guardarFormaDePagoAction({ ...input, destino: otro })).toHaveProperty("error");
    }
    expect(await guardarFormaDePagoAction({ ...input, destino, operation: "edit" })).toHaveProperty("error");
    expect(mocks.find).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.auth).not.toHaveBeenCalled();
  });
});
