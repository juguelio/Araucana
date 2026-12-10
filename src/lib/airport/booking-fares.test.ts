import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * La reserva de aeropuerto graba la ruta canónica del sentido del vuelo: `routeId`, tarifa y moneda
 * tienen que salir de esa misma ruta. Antes el ID salía de la ruta del sentido y el precio de la del
 * slug, así que una reserva podía quedar con la tarifa del otro sentido. Sin ruta activa para el
 * sentido, se rechaza en vez de registrar el viaje con la ruta equivocada.
 */

const mocks = {
  findUniqueRoute: vi.fn(),
  findManyFlights: vi.fn(),
  findFirstRoute: vi.fn(),
  createPassenger: vi.fn(),
  createReservation: vi.fn(),
  createPayment: vi.fn(),
  transaction: vi.fn()
};

const settings = vi.hoisted(() => ({
  extras: { zoneExtraCents: 0, sportsLuggageCents: 0, arrivalCutoffMinutes: 0 },
  coverage: { enabled: false, boundary: [] as Array<[number, number]>, exclusions: [] as Array<Array<[number, number]>>, extraBoundary: [] as Array<[number, number]> }
}));
vi.mock("./extras-settings", () => ({ getAirportExtras: async () => settings.extras }));
vi.mock("./pickup-zone-settings", () => ({ getAirportCoverage: async () => settings.coverage }));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    flight: { findMany: (...a: unknown[]) => mocks.findManyFlights(...a) },
    travelRoute: { findUnique: (...a: unknown[]) => mocks.findUniqueRoute(...a) },
    $transaction: (...a: unknown[]) => mocks.transaction(...a)
  }
}));

const { createAirportReservation, listAirportFlights } = await import("./booking");

const pasajero = {
  firstName: "Ana",
  lastName: "Gomez",
  email: "ana@example.com",
  phone: "+542942000000",
  documentType: "DNI",
  documentId: "30111222",
  nationality: "Argentina"
};

const reserva = (extra: Record<string, unknown> = {}, fromAdmin = false) =>
  createAirportReservation({
    routeSlug: "aeropuerto-chapelco-sma",
    flightNumber: "AR1656",
    direction: "ARRIVAL",
    serviceDate: "2030-01-01",
    passengerCount: 2,
    passenger: pasajero,
    ...extra
  } as Parameters<typeof createAirportReservation>[0], fromAdmin ? {
    fromAdmin: true,
    creator: { id: "admin-1", name: "Ana", email: "admin@example.com", role: "ADMIN" }
  } : {});

beforeEach(() => {
  vi.clearAllMocks();
  settings.extras = { zoneExtraCents: 0, sportsLuggageCents: 0, arrivalCutoffMinutes: 0 };
  settings.coverage = { enabled: false, boundary: [], exclusions: [], extraBoundary: [] };
  // La ruta de la página (slug): 25.000 por persona.
  mocks.findUniqueRoute.mockResolvedValue({
    id: "ruta-slug",
    slug: "aeropuerto-chapelco-sma",
    isActive: true,
    bookingMode: "AIRPORT",
    priceCents: 2500000,
    currency: "ARS"
  });
  mocks.findManyFlights.mockResolvedValue([
    {
      id: "vuelo-1",
      number: "AR1656",
      direction: "ARRIVAL",
      status: "SCHEDULED",
      scheduledAt: new Date("2030-01-01T18:45:00Z"),
      estimatedAt: null,
      reservations: [],
      assignments: []
    }
  ]);
  // La ruta canónica del sentido: 40.000 por persona.
  mocks.findFirstRoute.mockResolvedValue({ id: "ruta-arrival", priceCents: 4000000, currency: "ARS" });
  mocks.createPassenger.mockResolvedValue({ id: "pax-1" });
  mocks.createReservation.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
    id: "res-1",
    code: "ARC-3001-ABCDEF",
    totalCents: args.data.totalCents,
    currency: args.data.currency
  }));
  mocks.createPayment.mockResolvedValue({ id: "pago-1" });
  mocks.transaction.mockImplementation(async (cb: (tx: unknown) => Promise<unknown>) =>
    cb({
      flight: { findMany: (...a: unknown[]) => mocks.findManyFlights(...a) },
      travelRoute: { findFirst: (...a: unknown[]) => mocks.findFirstRoute(...a) },
      passenger: { create: (...a: unknown[]) => mocks.createPassenger(...a) },
      reservation: { create: (...a: unknown[]) => mocks.createReservation(...a) },
      payment: { create: (...a: unknown[]) => mocks.createPayment(...a) }
    })
  );
});

describe("reserva de aeropuerto: ruta y tarifa del mismo sentido", () => {
  it("cobra la tarifa de la ruta canónica, no la del slug de la página", async () => {
    const creada = await reserva();

    const data = mocks.createReservation.mock.calls[0][0].data;
    expect(data.routeId).toBe("ruta-arrival");
    expect(data.totalCents).toBe(8000000); // 2 pasajeros × 40.000, no 2 × 25.000
    expect(data.currency).toBe("ARS");
    expect(creada.totalCents).toBe(8000000);

    const pago = mocks.createPayment.mock.calls[0][0].data;
    expect(pago.amountCents).toBe(8000000);
  });

  it("usa el total y la moneda manuales solo para la carga administrativa", async () => {
    const precio = { overrideTotalCents: 123456, overrideCurrency: "USD" };
    await expect(reserva(precio, true)).resolves.toMatchObject({ totalCents: 123456, currency: "USD" });
    expect(mocks.createPayment.mock.calls[0][0].data).toMatchObject({ amountCents: 123456, currency: "USD" });
    await expect(reserva(precio)).resolves.toMatchObject({ totalCents: 8000000, currency: "ARS" });
    await expect(reserva({ overrideCurrency: "USD" }, true)).resolves.toMatchObject({ totalCents: 8000000, currency: "ARS" });
  });

  it("cobra media tarifa al menor y conserva su lugar en el cupo", async () => {
    await reserva({ halfFareCount: 1 });
    expect(mocks.createReservation.mock.calls[0][0].data).toMatchObject({
      passengerCount: 2,
      totalCents: 6000000,
      airportDetails: { create: { halfFareCount: 1 } }
    });
    expect(mocks.createPayment.mock.calls[0][0].data.amountCents).toBe(6000000);
  });

  it("rechaza más menores con media tarifa que lugares reservados", async () => {
    await expect(reserva({ halfFareCount: 3 })).rejects.toMatchObject({
      issues: expect.arrayContaining([expect.objectContaining({ path: ["halfFareCount"] })])
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("busca la ruta canónica con un orden estable", async () => {
    await reserva();
    expect(mocks.findFirstRoute.mock.calls[0][0]).toEqual({
      where: { bookingMode: "AIRPORT", specialType: "ARRIVAL", isActive: true },
      orderBy: { createdAt: "asc" }
    });
  });

  it("sin ruta activa para ese sentido rechaza la reserva en vez de usar la del otro sentido", async () => {
    mocks.findFirstRoute.mockResolvedValue(null);

    await expect(reserva()).rejects.toMatchObject({ code: "ROUTE_NOT_FOUND" });
    expect(mocks.createReservation).not.toHaveBeenCalled();
    expect(mocks.createPayment).not.toHaveBeenCalled();
  });

  it("un vuelo demorado con horario estimado futuro todavía se puede reservar", async () => {
    mocks.findManyFlights.mockResolvedValue([
      {
        id: "vuelo-2",
        number: "AR1656",
        direction: "ARRIVAL",
        status: "DELAYED",
        scheduledAt: new Date(Date.now() - 60 * 60 * 1000),
        estimatedAt: new Date(Date.now() + 3 * 60 * 60 * 1000),
        reservations: [],
        assignments: []
      }
    ]);

    await expect(reserva()).resolves.toMatchObject({ id: "res-1" });
    expect(mocks.createReservation).toHaveBeenCalledTimes(1);
  });
});

describe("reserva de aeropuerto: extras", () => {
  const verde: Array<[number, number]> = [[-40.17, -71.37], [-40.17, -71.30], [-40.13, -71.30], [-40.13, -71.37]];
  const naranja: Array<[number, number]> = [[-40.25, -71.45], [-40.25, -71.20], [-40.05, -71.20], [-40.05, -71.45]];

  beforeEach(() => {
    settings.extras = { zoneExtraCents: 500000, sportsLuggageCents: 300000, arrivalCutoffMinutes: 0 };
    settings.coverage = { enabled: true, boundary: verde, exclusions: [], extraBoundary: naranja };
  });

  it("suma el equipaje deportivo por bulto y guarda el precio vigente", async () => {
    await reserva({ sportsLuggageCount: 2, pickupPoint: [-40.15, -71.34] });
    expect(mocks.createReservation.mock.calls[0][0].data).toMatchObject({
      totalCents: 8000000 + 600000,
      airportDetails: { create: { sportsLuggageCount: 2, sportsLuggageUnitCents: 300000, zoneExtraCents: 0 } }
    });
    expect(mocks.createPayment.mock.calls[0][0].data.amountCents).toBe(8600000);
  });

  it("cobra el recargo cuando el punto cae en la zona con recargo", async () => {
    await reserva({ pickupPoint: [-40.10, -71.25] });
    expect(mocks.createReservation.mock.calls[0][0].data).toMatchObject({
      totalCents: 8000000 + 500000,
      airportDetails: { create: { zoneExtraCents: 500000 } }
    });
  });

  it("sin el mapa aplicado no cobra recargo de zona", async () => {
    settings.coverage = { ...settings.coverage, enabled: false };
    await reserva({ pickupPoint: [-40.10, -71.25] });
    expect(mocks.createReservation.mock.calls[0][0].data.totalCents).toBe(8000000);
  });

  it("el total manual del panel reemplaza también a los extras", async () => {
    await reserva({ sportsLuggageCount: 1, pickupPoint: [-40.10, -71.25], overrideTotalCents: 100000 }, true);
    expect(mocks.createReservation.mock.calls[0][0].data.totalCents).toBe(100000);
  });

  it("cierra el arribo antes de aterrizar según la configuración", async () => {
    settings.extras = { ...settings.extras, arrivalCutoffMinutes: 20 };
    vi.useFakeTimers({ now: new Date("2030-01-01T18:30:00Z"), toFake: ["Date"] });
    try {
      await expect(reserva()).rejects.toMatchObject({ code: "SCHEDULE_CLOSED" });
    } finally {
      vi.useRealTimers();
    }
  });
});

it.each(["ARRIVAL", "DEPARTURE"])("guarda $13.000 finales por un pasajero de Paihuén en %s", async direction => {
  settings.extras = { zoneExtraCents: 150_000, sportsLuggageCents: 300_000, arrivalCutoffMinutes: 0 };
  settings.coverage = { enabled: true, boundary: [], exclusions: [], extraBoundary: [[-41, -72], [-41, -71], [-40, -71], [-40, -72]] };
  const flights = await mocks.findManyFlights();
  mocks.findManyFlights.mockResolvedValue(flights.map((flight: { direction: string }) => ({ ...flight, direction })));
  await reserva({ direction, passengerCount: 1, sportsLuggageCount: 1, pickupPoint: [-40.17545, -71.39509] });
  expect(mocks.createReservation.mock.calls[0][0].data).toMatchObject({
    totalCents: 1_300_000, airportDetails: { create: {
      paihuenFareCents: 1_300_000, sportsLuggageCount: 1, sportsLuggageUnitCents: 0, zoneExtraCents: 0
    } }
  });
  expect(mocks.createPayment.mock.calls[0][0].data.amountCents).toBe(1_300_000);
});

describe("cupo de dos vuelos que comparten recorrida", () => {
  const combi = { id: "asig-a", vehicleId: "combi-1", vehicle: { name: "Trafic", seats: Array.from({ length: 19 }, (_, id) => ({ id })) } };
  type Detalle = { reservationId: string; isPrivate?: boolean; reservation: { passengerCount: number; status: string } };
  const vuelo = (id: string, number: string, pasajeros: number, extra = {}) => ({
    id, number, pickupGroupId: "recorrida", direction: "ARRIVAL", status: "SCHEDULED", source: "MANUAL",
    scheduledAt: new Date("2030-01-01T18:45:00Z"), estimatedAt: null,
    assignments: [combi], reservations: [
      { reservationId: `reserva-${id}`, reservation: { passengerCount: pasajeros, status: "CONFIRMED" } }
    ] as Detalle[],
    ...extra
  });
  const fecha = "2030-01-01";

  function preparar(elegido: ReturnType<typeof vuelo>, companero: ReturnType<typeof vuelo>) {
    mocks.findManyFlights.mockResolvedValueOnce([elegido]).mockResolvedValueOnce([elegido, companero]);
  }

  it("la consulta pública cuenta una sola combi y los pasajeros de los dos vuelos", async () => {
    const primero = vuelo("vuelo-1", "AR1656", 6);
    const segundo = vuelo("vuelo-2", "AR1658", 8);
    preparar(primero, segundo);
    expect(await listAirportFlights({ date: fecha })).toMatchObject([
      { occupied: 14, capacity: 15, available: 1, bookable: true, privateBookable: true }
    ]);
    expect(mocks.findManyFlights).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { pickupGroupId: { in: ["recorrida"] } }
    }));
  });

  it.each([false, true])("el alta rechaza exceder el cupo compartido (fromAdmin=%s)", async (fromAdmin) => {
    preparar(vuelo("vuelo-1", "AR1656", 6), vuelo("vuelo-2", "AR1658", 8));
    await expect(reserva({}, fromAdmin)).rejects.toMatchObject({ code: "CAPACITY_FULL" });
    expect(mocks.createReservation).not.toHaveBeenCalled();
  });

  it("informa si el importe del grupo supera el rango que admite el pago", async () => {
    await expect(reserva({ passengerCount: 1000 }, true)).rejects.toMatchObject({ code: "INVALID_AMOUNT" });
    expect(mocks.createReservation).not.toHaveBeenCalled();
  });

  it("agregar una nave distinta vuelve a habilitar lugares", async () => {
    preparar(vuelo("vuelo-1", "AR1656", 12), vuelo("vuelo-2", "AR1658", 12, {
      assignments: [combi, { ...combi, id: "asig-b", vehicleId: "combi-2" }]
    }));
    await expect(reserva()).resolves.toMatchObject({ id: "res-1" });
  });

  it("sin nave admite grupos grandes y contabiliza únicamente las reservas compartidas vigentes", async () => {
    const primero = vuelo("vuelo-1", "AR1656", 11, { assignments: [] });
    const segundo = vuelo("vuelo-2", "AR1658", 12, { assignments: [] });
    segundo.reservations.push({ reservationId: "cancelada", reservation: { passengerCount: 7, status: "CANCELLED" } });
    preparar(primero, { ...segundo, reservations: [
      ...segundo.reservations,
      { reservationId: "privada", isPrivate: true, reservation: { passengerCount: 10, status: "CONFIRMED" } }
    ] });
    expect(await listAirportFlights({ date: fecha })).toMatchObject([
      { occupied: 23, capacity: 0, available: null, bookable: true }
    ]);
    preparar(primero, segundo);
    await expect(reserva({ passengerCount: 75 }, true)).resolves.toMatchObject({ id: "res-1" });
  });
});
