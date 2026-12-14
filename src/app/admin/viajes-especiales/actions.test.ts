import { beforeEach, expect, it, vi } from "vitest";
import { addTripPayment, cancelTrip, changeTripStatus, saveTrip } from "./actions";
import { emptyLeg, tripPaymentTotals, type PaymentInput } from "@/lib/special-trips/data";

const db = vi.hoisted(() => ({
  lock: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  audit: vi.fn()
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({
      $queryRaw: db.lock,
      specialTrip: { findUnique: db.findUnique, update: db.update, create: db.create },
      user: { count: async () => 0, findMany: async () => [] },
      vehicle: { count: async () => 0, findMany: async () => [] }
    })
  }
}));
vi.mock("@/lib/auth/admin", () => ({ getCurrentReservationsUserOrRedirect: async () => ({ id: "operador" }) }));
vi.mock("@/lib/audit/entity", () => ({ recordEntityAudit: db.audit, listChange: () => null }));
vi.mock("@/lib/special-trips/conflicts", () => ({
  lockFleet: async () => {}, driverConflicts: async () => [], fleetConflicts: async () => [], conflictKey: () => "", recordAcceptance: async () => {}
}));
vi.mock("@/lib/driver/absences", () => ({ driverAbsenceProblem: async () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(url); } }));

const operationId = "05b75170-fdfc-45a7-9874-cb57ffeed2d5";
const deposit: PaymentInput = { date: "", amount: "300.00", note: "Seña importada" };

function paymentForm(amount: string, currency = "ARS") {
  const data = new FormData();
  data.set("date", "2026-11-22");
  data.set("kind", "PAYMENT");
  data.set("currency", currency);
  data.set("amount", amount);
  data.set("note", "");
  return data;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.findUnique.mockResolvedValue({ client: "Grupo", currency: "ARS", totalCents: 100_000, payments: [deposit] });
});

const version = "2026-12-02T00:00:00.000Z";
const trip = { id: "viaje", client: "Grupo", status: "CONFIRMED", payments: [deposit], updatedAt: new Date(version) };

it("cambia sólo el estado desde la agenda y registra el cambio con la versión vigente", async () => {
  db.findUnique.mockResolvedValue(trip);
  const updated = { ...trip, status: "COMPLETED" };
  db.update.mockResolvedValue(updated);
  const form = new FormData();
  form.set("status", "COMPLETED");
  form.set("client", "Otro cliente");
  expect(await changeTripStatus(trip.id, version, {}, form)).toEqual({});
  expect(db.lock).toHaveBeenCalledBefore(db.findUnique);
  expect(db.update).toHaveBeenCalledWith({ where: { id: trip.id }, data: { status: "COMPLETED" } });
  expect(db.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "UPDATE", before: trip, after: updated }));
});

it.each([
  ["CONFIRMED", "INVALID", version], ["CONFIRMED", "CANCELLED", version],
  ["CANCELLED", "PENDING", version], ["CONFIRMED", "PENDING", "otra versión"]
])("rechaza un cambio rápido de %s a %s que requiere revisión", async (current, next, revision) => {
  db.findUnique.mockResolvedValue({ ...trip, status: current });
  const form = new FormData();
  form.set("status", next);
  expect((await changeTripStatus(trip.id, revision, {}, form)).error).toBeTruthy();
  expect(db.update).not.toHaveBeenCalled();
  expect(db.audit).not.toHaveBeenCalled();
});

it.each([null, "", "  \n ", "a".repeat(1001)])("exige un motivo válido para cancelar", async (reason) => {
  const form = new FormData();
  if (reason !== null) form.set("cancellationReason", reason);
  expect((await cancelTrip(trip.id, version, {}, form)).error).toBeTruthy();
  expect(db.update).not.toHaveBeenCalled();
  expect(db.audit).not.toHaveBeenCalled();
});

it("cancela sin modificar datos del viaje y registra el motivo una sola vez", async () => {
  const form = new FormData();
  form.set("cancellationReason", "  Suspendido por nieve  ");
  const data = { status: "CANCELLED", cancellationReason: "Suspendido por nieve" };
  const cancelled = { ...trip, ...data };
  db.findUnique.mockResolvedValueOnce(trip).mockResolvedValue(cancelled);
  db.update.mockResolvedValue(cancelled);

  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(cancelTrip(trip.id, version, {}, form)).rejects.toThrow("?cancelado=1");
  }
  expect(db.lock).toHaveBeenCalledBefore(db.findUnique);
  expect(db.update).toHaveBeenCalledTimes(1);
  expect(db.update).toHaveBeenCalledWith({ where: { id: trip.id }, data });
  expect(db.audit).toHaveBeenCalledTimes(1);
  expect(db.audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "CANCEL", before: trip, after: cancelled }));
});

it("protege una cancelación anterior frente a otra ficha abierta", async () => {
  const form = new FormData();
  form.set("cancellationReason", "Cambio de fecha");
  db.findUnique.mockResolvedValue({ ...trip, status: "CANCELLED", cancellationReason: "Nieve", updatedAt: new Date(+trip.updatedAt + 1) });
  expect((await cancelTrip(trip.id, version, {}, form)).error).toContain("viaje cambió");
  expect(db.update).not.toHaveBeenCalled();
});

it("guarda un viaje de varios días con recorridos, contacto y seña", async () => {
  db.create.mockResolvedValue({ id: "viaje", client: "Grupo" });
  const legs = [
    { ...emptyLeg, origin: "San Martín", destination: "Lago Puelo", departure: "2026-12-01T00:00", stops: "El Bolsón\nCerro Radal" },
    { ...emptyLeg, origin: "Lago Puelo", destination: "El Hoyo", departureDate: "2026-12-02", points: [
      { name: "Puerto Patriada", date: "2026-12-02", amount: "12500,50" },
      { name: "Cascada Corbata Blanca", date: "", amount: "" }
    ] },
    { ...emptyLeg, origin: "El Hoyo", destination: "San Martín", departureDate: "2026-12-04" }
  ];
  const payments = [{ date: "2026-11-22", amount: "300.00", kind: "DEPOSIT", note: "" }];
  const form = new FormData();
  for (const [key, value] of Object.entries({
    client: "Grupo", contactName: "Ana", contactPhone: "+54 9 2944 123456", serviceDate: "2026-12-01",
    endDate: "2026-12-04", status: "PENDING", billingMode: "FIXED", currency: "ARS", total: "1000",
    legs: JSON.stringify(legs), assignments: "[]", payments: JSON.stringify(payments)
  })) form.set(key, value);

  for (const departure of ["", "2026-12-02T09:35", "2026-12-01T25:00"]) {
    form.set("legs", JSON.stringify([{ ...legs[0], departure }, ...legs.slice(1)]));
    expect((await saveTrip(null, null, {}, form)).error).toBeTruthy();
    expect(db.create).not.toHaveBeenCalled();
  }
  form.set("legs", JSON.stringify(legs));
  await expect(saveTrip(null, null, {}, form)).rejects.toThrow("?guardado=1");
  expect(db.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    contactName: "Ana", contactPhone: "+54 9 2944 123456", serviceDate: new Date("2026-12-01T00:00:00Z"),
    endDate: new Date("2026-12-04T00:00:00Z"), totalCents: 100_000, legs, payments
  }) });
  expect(tripPaymentTotals(100_000, db.create.mock.calls[0][0].data.payments).balance).toBe(70_000);
});

it("agrega un pago al saldo de una seña importada sin sobrescribirla", async () => {
  await expect(addTripPayment("viaje", operationId, {}, paymentForm("700"))).rejects.toThrow("?cobro=1#facturacion");
  expect(db.lock).toHaveBeenCalledBefore(db.findUnique);
  expect(db.update).toHaveBeenCalledWith({ where: { id: "viaje" }, data: { payments: [
    deposit, { id: operationId, kind: "PAYMENT", date: "2026-11-22", amount: "700.00", note: "" }
  ] } });
  const payments = db.update.mock.calls[0][0].data.payments;
  expect(tripPaymentTotals(100_000, payments)).toEqual({ paid: 100_000, balance: 0 });
});

it("rechaza un pago excesivo o que quedó abierto con una moneda vieja", async () => {
  await expect(addTripPayment("viaje", operationId, {}, paymentForm("700,01"))).resolves.toEqual({ error: "El cobro supera el saldo pendiente." });
  await expect(addTripPayment("viaje", operationId, {}, paymentForm("10", "USD"))).resolves.toEqual({ error: "La moneda del viaje cambió. Volvé a abrir la ficha." });
  expect(db.update).not.toHaveBeenCalled();
});

it("tolera repetir la misma operación después de que ya se registró", async () => {
  db.findUnique.mockResolvedValue({ client: "Grupo", currency: "ARS", totalCents: 100_000, payments: [
    deposit, { id: operationId, kind: "PAYMENT", date: "2026-11-22", amount: "700.00", note: "" }
  ] });
  await expect(addTripPayment("viaje", operationId, {}, paymentForm("700"))).rejects.toThrow("?cobro=1#facturacion");
  expect(db.update).not.toHaveBeenCalled();
  expect(db.audit).not.toHaveBeenCalled();
});

it("al editar una vuelta recalcula el origen, la fecha y conserva ambos choferes", async () => {
  const vehicles = [{ vehicleId: "combi", driverId: "uno", coDriverId: "dos" }];
  db.findUnique.mockResolvedValue({ ...trip, payments: [], assignments: [
    { ...vehicles[0], startsAt: new Date("2027-01-15T11:00Z"), endsAt: new Date("2027-01-18T23:00Z") }
  ] });
  db.update.mockResolvedValue(trip);
  const form = new FormData();
  const legs = [
    { ...emptyLeg, origin: "Neuquén", destination: "Bariloche", legKind: "transfer", departure: "2027-01-15T08:00" },
    { ...emptyLeg, origin: "Dina Huapi", destination: "Catedral", legKind: "outing", originMode: "manual", departureDate: "2027-01-16" },
    { ...emptyLeg, origin: "Catedral", destination: "San Martín", legKind: "return", originMode: "auto", departureDate: "2027-01-20" }
  ];
  for (const [key, value] of Object.entries({
    client: "Grupo", serviceDate: "2027-01-15", status: "CONFIRMED", billingMode: "UNKNOWN", currency: "ARS",
    legs: JSON.stringify(legs), payments: "[]",
    assignments: JSON.stringify([{ ...vehicles[0], start: "2027-01-15T08:00", end: "2027-01-20T20:00" }])
  })) form.set(key, value);
  await expect(saveTrip(trip.id, version, {}, form)).rejects.toThrow("?guardado=1");
  expect(db.update.mock.calls[0][0].data).toMatchObject({
    endDate: new Date("2027-01-20"), legs: [legs[0], legs[1], { origin: "Bariloche", destination: "Neuquén" }],
    assignments: { createMany: { data: [{ ...vehicles[0], endsAt: new Date("2027-01-20T23:00Z") }] } }
  });
});
