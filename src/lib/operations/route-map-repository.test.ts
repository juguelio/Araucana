import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyLeg } from "@/lib/special-trips/data";
import { cargarMapaDeRecorridos } from "./route-map-repository";

const db = vi.hoisted(() => ({
  $queryRaw: vi.fn(), schedule: { findMany: vi.fn() }, specialTrip: { findMany: vi.fn() },
  flight: { findMany: vi.fn() }, chapelcoOperationDay: { findMany: vi.fn() }, chapelcoReservationDetails: { findMany: vi.fn() }
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));

const dateKey = "2026-12-01";
const day = (key: string) => new Date(`${key}T00:00:00Z`);
const time = (local: string) => new Date(`${local}:00-03:00`);
const bus = { id: "bus", name: "Mercedes", internalNumber: "152" };
const van = { id: "van", name: "Trafic", internalNumber: null };

beforeEach(() => {
  vi.resetAllMocks();
  db.$queryRaw.mockResolvedValue([]);
  for (const model of [db.schedule, db.specialTrip, db.flight, db.chapelcoOperationDay, db.chapelcoReservationDetails]) {
    model.findMany.mockResolvedValue([]);
  }
});

describe("datos del mapa temporal de salidas", () => {
  it("conserva programadas sin reservas, refuerzos y coordenadas del recorrido", async () => {
    db.$queryRaw.mockResolvedValue([{ area: "RUTA", id: "noviembre" }, { area: "RUTA", id: "enero" }]);
    db.schedule.findMany.mockResolvedValue([{
      id: "noviembre", routeId: "r", departureAt: time("2026-11-15T12:00"), arrivalAt: time("2026-11-15T14:00"),
      vehicle: bus, extraUnits: [{ vehicle: van }], _count: { reservations: 0 },
      route: { from: "Parador de prueba", to: "NQN", stops: [
        { name: "Parador de prueba", minutes: 0, latitude: -41, longitude: -71 },
        { name: "Intermedia", minutes: 60, latitude: -40.7, longitude: -70.7 }
      ] }
    }]);
    const result = await cargarMapaDeRecorridos(dateKey, false);
    expect(result.from).toBe(+time("2026-11-28T00:00"));
    expect(result.until).toBe(+time("2026-12-05T00:00"));
    expect(db.schedule.findMany.mock.calls[0][0].where.id.in).toEqual(["noviembre", "enero"]);
    expect(db.schedule.findMany.mock.calls[0][0].where.status.notIn).toEqual(
      expect.arrayContaining(["CLOSED", "INACTIVE", "CANCELLED", "CANCELED"])
    );
    expect(result.movements[0]).toMatchObject({
      noPassengers: true, from: { coords: [-41, -71] }, to: { name: "Neuquén" },
      href: "/admin/salidas-del-dia?date=2026-11-15&salida=noviembre#ruta-r-2026-11-15T15%3A00%3A00.000Z",
      stops: [{ place: { name: "Intermedia" }, at: +time("2026-11-15T13:00") }]
    });
    expect(result.duties.map(d => d.vehicle.id)).toEqual(["bus", "van"]);
  });

  it("proyecta las rutas sin nave principal y conserva sus unidades extra", async () => {
    const base = {
      routeId: "r", departureAt: time("2026-12-01T11:00"), arrivalAt: time("2026-12-01T17:00"),
      route: { from: "SMA", to: "NQN", stops: [] }, vehicle: null, _count: { reservations: 0 }
    };
    db.schedule.findMany.mockResolvedValue([
      { ...base, id: "pendiente", extraUnits: [] }, { ...base, id: "con-extra", extraUnits: [{ vehicle: van }] }
    ]);
    const { movements, duties } = await cargarMapaDeRecorridos(dateKey, false);
    expect(movements[0]).toMatchObject({ vehicles: [], to: { name: "Neuquén" },
      href: "/admin/salidas-del-dia?date=2026-12-01&salida=pendiente#ruta-pendiente" });
    expect(movements[1].vehicles).toEqual([{ id: "van", label: "Trafic" }]);
    expect(duties).toHaveLength(1);
  });

  it("lee los puntos históricos con label y lat/lng aunque la etiqueta sea distinta del destino", async () => {
    db.specialTrip.findMany.mockResolvedValue([{
      updatedAt: day(dateKey),
      id: "hist", client: "Histórico", serviceDate: day(dateKey), endDate: null, assignments: [],
      legs: [{ ...emptyLeg, origin: "SMA", destination: "Estancia Las Flores", mapPoints: [
        { label: "Salida", location: { lat: -40.1573, lng: -71.3528 } },
        { label: "Puente", location: { lat: -40.2, lng: -71.4 } },
        { label: "Estancia", location: { lat: -40.2201, lng: -71.4102 } }
      ] }]
    }]);
    const { movements } = await cargarMapaDeRecorridos(dateKey);
    expect(movements[0]).toMatchObject({
      from: { name: "San Martín de los Andes", coords: [-40.1573, -71.3528] },
      to: { name: "Estancia Las Flores", coords: [-40.2201, -71.4102] },
      stops: [{ place: { name: "Puente", coords: [-40.2, -71.4] } }]
    });
  });

  it("proyecta los pines propios en orden, incluso en dos direcciones de la misma localidad", async () => {
    db.specialTrip.findMany.mockResolvedValue([{
      updatedAt: day(dateKey),
      id: "pins", client: "Visita", serviceDate: day(dateKey), endDate: null, assignments: [],
      legs: [{ ...emptyLeg, origin: "NQN", originPoint: [-38.94, -68.07], destination: "Estancia", destinationPoint: [-40.2, -71.4],
        points: [{ name: "NQN", point: [-38.95, -68.09], date: "", amount: "" }],
        mapPoints: [{ label: "Anterior", location: { lat: -40.4, lng: -69 } }] }]
    }]);
    const { movements } = await cargarMapaDeRecorridos(dateKey);
    expect(movements[0]).toMatchObject({
      from: { name: "Neuquén", coords: [-38.94, -68.07] },
      stops: [{ place: { name: "Neuquén", coords: [-38.95, -68.09] } }],
      to: { name: "Estancia", coords: [-40.2, -71.4] }
    });
  });

  it("ubica el paseo sin hora solo en su día y termina donde empezó", async () => {
    db.specialTrip.findMany.mockResolvedValue([{
      updatedAt: day(dateKey), id: "paseo", client: "Grupo", assignments: [],
      serviceDate: day("2026-11-30"), endDate: day("2026-12-03"),
      legs: [
        { ...emptyLeg, origin: "NQN", destination: "SMA", departure: "2026-11-30T08:00", legKind: "transfer" },
        { ...emptyLeg, origin: "SMA", destination: "Mirador", destinationPoint: [-40.2, -71.4], departureDate: dateKey, legKind: "outing" }
      ]
    }]);
    const { movements } = await cargarMapaDeRecorridos(dateKey);
    expect(movements[1]).toMatchObject({
      firstDay: dateKey, lastDay: dateKey, start: null, end: null,
      from: { name: "San Martín de los Andes" }, to: { name: "San Martín de los Andes" },
      stops: [{ place: { name: "Mirador", coords: [-40.2, -71.4] } }]
    });
  });

  it("separa relevos parciales de los tramos y conserva la estadía entre ida y vuelta", async () => {
    db.specialTrip.findMany.mockResolvedValue([{
      updatedAt: day(dateKey),
      id: "viaje", client: "Grupo", serviceDate: day("2026-11-30"), endDate: day("2026-12-03"),
      assignments: [
        { startsAt: time("2026-11-30T20:00"), endsAt: time("2026-12-01T01:00"), vehicle: bus },
        { startsAt: time("2026-12-03T10:15"), endsAt: time("2026-12-03T12:00"), vehicle: van }
      ],
      legs: [
        { ...emptyLeg, origin: "SMA", destination: "NQN", departure: "2026-11-30T20:00", arrival: "2026-12-01T01:00" },
        { ...emptyLeg, origin: "NQN", destination: "Lugar propio", mapPoints: [{ name: "Lugar propio", location: { latitude: -41, longitude: -69, precision: "place" } }],
          departure: "2026-12-03T10:00", arrival: "2026-12-03T11:30" }
      ]
    }]);
    const { movements, duties } = await cargarMapaDeRecorridos(dateKey);
    expect(movements[0]).toMatchObject({ firstDay: "2026-11-30", lastDay: "2026-12-01", serviceLastDay: "2026-12-03",
      end: +time("2026-12-01T01:00"), stayThrough: +time("2026-12-03T10:00"), vehicles: [{ id: "bus" }] });
    expect(movements[1]).toMatchObject({ to: { coords: [-41, -69] }, vehicles: [], partiallyAssigned: true });
    expect(duties[1]).toMatchObject({ vehicle: { id: "van" }, start: +time("2026-12-03T10:15"), origin: null });
  });

  it("deja los horarios pendientes incluso con una asignación fechada", async () => {
    db.specialTrip.findMany.mockResolvedValue([{
      updatedAt: day(dateKey),
      id: "importado", client: "Importado", serviceDate: day(dateKey), endDate: null,
      legs: [{ ...emptyLeg, description: "Únicamente texto" }],
      assignments: [{ startsAt: time("2026-12-01T08:00"), endsAt: time("2026-12-01T20:00"), vehicle: bus }]
    }]);
    const result = await cargarMapaDeRecorridos(dateKey);
    expect(result.movements[0]).toMatchObject({ firstDay: dateKey, lastDay: dateKey, start: null, end: null,
      from: null, to: null, vehicles: [{ id: "bus" }] });
    expect(result.duties[0].end).toBe(+time("2026-12-01T20:00"));
  });

  it("convierte la vuelta compartida en una recorrida y deja las privadas separadas", async () => {
    const base = {
      direction: "DEPARTURE", pickupGroupId: "grupo", estimatedAt: time("2026-12-01T09:30"),
      pickupStartOverrideAt: time("2026-12-01T10:00"), pickupStartInitialAt: null, reservations: [], _count: { reservations: 1 }
    };
    db.flight.findMany.mockResolvedValue([
      { ...base, id: "a", number: "AR1", scheduledAt: time("2026-12-01T12:00"), assignments: [{ vehicle: bus, privateReservationId: null }],
        reservations: [{ reservationId: "priv", privateStops: [{ destination: "Junín de los Andes", passengers: 2 }] }] },
      { ...base, id: "b", number: "AR2", scheduledAt: time("2026-12-01T12:15"),
        assignments: [{ vehicle: van, privateReservationId: null }, { vehicle: bus, privateReservationId: null }] }
    ]);
    const result = await cargarMapaDeRecorridos(dateKey);
    expect(result.movements).toHaveLength(2);
    const shared = result.movements.find(m => m.id.startsWith("vuelta"))!;
    expect(shared).toMatchObject({ from: { name: "San Martín de los Andes" }, to: { name: "Aeropuerto Chapelco" },
      start: +time("2026-12-01T10:00"), end: +time("2026-12-01T12:15"), estimated: true });
    expect(shared.vehicles.map(v => v.id)).toEqual(["bus", "van"]);
    expect(db.flight.findMany.mock.calls[0][0].where).toMatchObject({ source: { not: "RETIRADO" } });
    expect(result.movements[0]).toMatchObject({ id: "privado-priv", from: { name: "Junín de los Andes" }, vehicles: [] });
    expect(result.duties).toHaveLength(2);
  });

  it("una reserva de Chapelco sin día operativo y una guardia sin tramo se conservan", async () => {
    db.chapelcoReservationDetails.findMany.mockResolvedValue([{ serviceDate: day(dateKey), ascentSlot: "08:30", reservation: { routeId: "r" } }]);
    db.chapelcoOperationDay.findMany.mockResolvedValue([{
      id: "op", serviceDate: day("2026-12-02"), routeId: "r", status: "OPEN",
      vehicleDuties: [{ id: "guardia", vehicle: bus }], runs: []
    }]);
    const result = await cargarMapaDeRecorridos(dateKey);
    expect(result.movements).toHaveLength(2);
    expect(result.movements.find(m => m.id.endsWith("-jornada"))).toMatchObject({ from: null, to: null, start: null, end: null });
    expect(result.movements.find(m => m.id.includes("-slot-"))).toMatchObject({ start: +time("2026-12-01T08:30"), end: null, vehicles: [] });
    expect(result.duties[0]).toMatchObject({ vehicle: { id: "bus" }, start: +time("2026-12-02T00:00"), end: +time("2026-12-03T00:00") });
  });

  it("proyecta todas las naves y los puntos propios de un arribo privado", async () => {
    db.flight.findMany.mockResolvedValue([{
      id: "f", direction: "ARRIVAL", number: "AR1", pickupGroupId: null,
      scheduledAt: time("2026-12-01T15:00"), estimatedAt: null, pickupStartOverrideAt: null, pickupStartInitialAt: null,
      reservations: [{ reservationId: "priv", privateStops: [
        { destination: "Hotel del grupo", passengers: 8, point: [-40.16, -71.36] },
        { destination: "Camping del grupo", passengers: 3, point: [-40.17, -71.37] }
      ] }], assignments: [{ vehicle: bus, privateReservationId: "priv" }, { vehicle: van, privateReservationId: "priv" }],
      _count: { reservations: 0 }
    }]);
    const { movements, duties } = await cargarMapaDeRecorridos(dateKey);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({ id: "privado-priv", vehicles: [{ id: "bus" }, { id: "van" }],
      stops: [{ place: { coords: [-40.16, -71.36] } }], to: { name: "Camping del grupo", coords: [-40.17, -71.37] } });
    expect(duties.map(d => d.vehicle.id)).toEqual(["bus", "van"]);
  });

  it("omite una jornada cancelada de Chapelco aunque conserve reservas y guardias", async () => {
    db.chapelcoReservationDetails.findMany.mockResolvedValue([{ serviceDate: day(dateKey), ascentSlot: "08:30", reservation: { routeId: "r" } }]);
    db.chapelcoOperationDay.findMany.mockResolvedValue([{
      id: "op", serviceDate: day(dateKey), routeId: "r", status: "CANCELLED",
      vehicleDuties: [{ id: "guardia", vehicle: bus }], runs: []
    }]);
    const result = await cargarMapaDeRecorridos(dateKey);
    expect(result.movements).toEqual([]);
    expect(result.duties).toEqual([]);
  });
});
