import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerAirportPayment } from "./airport-payment";

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), upsert: vi.fn(), confirm: vi.fn(), store: vi.fn(), delete: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/db/prisma", () => {
  const client = { auditLog: { create: mocks.audit }, reservation: { findMany: mocks.findMany, updateMany: mocks.confirm }, payment: { upsert: mocks.upsert } };
  return { prisma: { ...client, $transaction: (run: (tx: typeof client) => unknown) => run(client) } };
});
vi.mock("@/lib/payments/receipt-storage", () => ({ storeManualPaymentReceipt: mocks.store }));
vi.mock("@vercel/blob", () => ({ del: mocks.delete }));

const reservations = [
  { id: "out", code: "ARC-TEST-OUT", totalCents: 3500000 },
  { id: "back", code: "ARC-TEST-BACK", totalCents: 4000000 },
  { id: "third", code: "ARC-TEST-THIRD", totalCents: 2500000 }
].map((reservation) => ({
  ...reservation, currency: "ARS", status: "PENDING_PAYMENT", bookingMode: "AIRPORT",
  payment: { provider: "MANUAL", status: "PENDING", receiptBlobPathname: null }
}));
const quote = reservations.map(({ code, currency, totalCents }) => ({ code, currency, totalCents }));
const details = { reference: "123" };
const receipt = new File(["%PDF-1.7"], "transferencia.pdf", { type: "application/pdf" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "test");
  mocks.findMany.mockResolvedValue(reservations);
  mocks.store.mockResolvedValue({ blobPathname: "transferencias/prueba.pdf", fileName: receipt.name });
  mocks.delete.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllEnvs());

it("sube exactamente un archivo y registra sólo el importe de cada una de las tres reservas", async () => {
  await expect(registerAirportPayment(quote, details, receipt)).resolves.toEqual(quote.map(({ code }) => code));
  expect(mocks.store).toHaveBeenCalledExactlyOnceWith(quote[0].code, receipt);
  const [first, second, third] = mocks.upsert.mock.calls.map(([{ update }]) => update);
  expect(first).toMatchObject({ amountCents: quote[0].totalCents, receiptBlobPathname: "transferencias/prueba.pdf" });
  expect(second).toMatchObject({ amountCents: quote[1].totalCents, transferGroupId: first.transferGroupId });
  expect(third).toMatchObject({ amountCents: quote[2].totalCents, transferGroupId: first.transferGroupId });
  expect(second).not.toHaveProperty("receiptBlobPathname");
  expect(third).not.toHaveProperty("receiptBlobPathname");
  expect(mocks.audit).toHaveBeenCalledTimes(3);
  expect(mocks.confirm).toHaveBeenCalledWith({ where: { id: { in: ["out", "back", "third"] }, status: "PENDING_PAYMENT" }, data: { status: "CONFIRMED" } });
});

it("descarta el archivo nuevo si otra operación confirma un tramo mientras se sube", async () => {
  mocks.findMany.mockResolvedValueOnce(reservations).mockResolvedValueOnce([
    reservations[0], { ...reservations[1], payment: { ...reservations[1].payment, status: "APPROVED" } }
  ]);
  await expect(registerAirportPayment(quote, details, receipt)).rejects.toMatchObject({ code: "PAYMENT_LOCKED" });
  expect(mocks.delete).toHaveBeenCalledExactlyOnceWith("transferencias/prueba.pdf");
  expect(mocks.upsert).not.toHaveBeenCalled();
});

it("rechaza el cobro si el precio cambió desde la revisión", async () => {
  mocks.findMany.mockResolvedValueOnce([reservations[0], { ...reservations[1], totalCents: 4200000 }, reservations[2]]);
  await expect(registerAirportPayment(quote, details)).rejects.toThrow("Cambió el importe");
  expect(mocks.upsert).not.toHaveBeenCalled();
});

it("impide que una misma reserva cuente dos veces en el pago", async () => {
  await expect(registerAirportPayment([...quote, quote[1]], details)).rejects.toThrow("ya está incluida");
  expect(mocks.upsert).not.toHaveBeenCalled();
});
