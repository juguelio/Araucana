import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  excursion: { findUniqueOrThrow: vi.fn() },
  excursionDeparture: { findUnique: vi.fn(), findMany: vi.fn() },
  excursionBooking: { aggregate: vi.fn(), create: vi.fn() },
  surveyOffer: { updateMany: vi.fn() },
  $queryRaw: vi.fn(),
  $transaction: vi.fn()
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
import { createExcursionBooking } from "./booking-repository";

const departure = new Date("2027-02-01T12:00:00.000Z");

function sale(departureAt = departure) {
  return {
    code: "PRIVA0001", shortCode: "AAAA1111", excursionId: "e1", departureAt, passengerCount: 2, totalCents: 9000000,
    passenger: { firstName: "Marta", lastName: "Gómez", email: "marta@example.test", phone: "+5492944123456", documentType: "DNI", documentId: "30111222" }
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(fn => fn(db));
  db.excursionBooking.create.mockImplementation(async ({ data }) => ({ id: "b1", ...data }));
  db.excursionBooking.aggregate.mockResolvedValue({ _sum: { passengerCount: 2 } });
  db.excursionDeparture.findMany.mockResolvedValue([{ departureAt: departure }]);
});

describe("alta de oficina con venta online abierta", () => {
  it("rechaza una salida que no está publicada y sugiere las próximas", async () => {
    db.excursion.findUniqueOrThrow.mockResolvedValue({ currency: "ARS", onlineCapacity: 10 });
    db.excursionDeparture.findUnique.mockResolvedValue(null);
    await expect(createExcursionBooking(sale(new Date("2027-02-01T12:05:00.000Z")))).rejects.toThrow("no está publicada");
    expect(db.excursionBooking.create).not.toHaveBeenCalled();
  });

  it("avisa cuando la excursión no tiene ninguna salida publicada", async () => {
    db.excursion.findUniqueOrThrow.mockResolvedValue({ currency: "ARS", onlineCapacity: 10 });
    db.excursionDeparture.findUnique.mockResolvedValue(null);
    db.excursionDeparture.findMany.mockResolvedValue([]);
    await expect(createExcursionBooking(sale())).rejects.toThrow("Cargá primero las fechas");
  });

  it("acepta la salida publicada y guarda cuando hay lugar", async () => {
    db.excursion.findUniqueOrThrow.mockResolvedValue({ currency: "ARS", onlineCapacity: 10 });
    db.excursionDeparture.findUnique.mockResolvedValue({ id: "d1" });
    await expect(createExcursionBooking(sale())).resolves.toMatchObject({ passengerCount: 2 });
    expect(db.excursionBooking.create).toHaveBeenCalled();
  });

  it("frena cuando la salida publicada ya no tiene lugares", async () => {
    db.excursion.findUniqueOrThrow.mockResolvedValue({ currency: "ARS", onlineCapacity: 3 });
    db.excursionDeparture.findUnique.mockResolvedValue({ id: "d1" });
    db.excursionBooking.aggregate.mockResolvedValue({ _sum: { passengerCount: 2 } });
    await expect(createExcursionBooking(sale())).rejects.toThrow("No quedan suficientes lugares");
    expect(db.excursionBooking.create).not.toHaveBeenCalled();
  });

  it("sin cupo online mantiene la carga libre de fecha y hora", async () => {
    db.excursion.findUniqueOrThrow.mockResolvedValue({ currency: "ARS", onlineCapacity: null });
    await expect(createExcursionBooking(sale(new Date("2027-02-01T12:05:00.000Z")))).resolves.toBeTruthy();
    expect(db.excursionDeparture.findUnique).not.toHaveBeenCalled();
  });
});
