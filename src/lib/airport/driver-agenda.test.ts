import { describe, expect, it } from "vitest";
import { vuelosPorChofer } from "./driver-agenda";

const date = "2031-04-09";
function assignment(vehicleId: string, driverId: string | null, privateReservationId: string | null = null) {
  return {
    vehicleId, vehicle: { name: vehicleId }, driverId, privateReservationId,
    driver: driverId ? { name: driverId, email: driverId + "@example.com" } : null
  };
}
const flight = { id: "A", pickupGroupId: "recorrida", assignments: [assignment("01", "Ana")], reservations: [] };

describe("vuelosPorChofer", () => {
  it("cuenta una vez por chofer aunque maneje dos combis y sólo genera un ancla por vuelo", () => {
    const assignments = [assignment("01", "Ana"), assignment("02", "Ana"), assignment("03", "Luis")];
    const drivers = vuelosPorChofer(new Map([[date, [{ ...flight, assignments }]]]));
    expect(drivers.map(d => [d.nombre, d.total])).toEqual([["Ana", 1], ["Luis", 1]]);
    expect(drivers[0].dias.get(date)?.[0].units.map(u => u.vehicle)).toEqual(["01", "02"]);
    expect(drivers.map(d => d.dias.get(date)?.[0].first)).toEqual([true, false]);
  });

  it("hereda la combi compartida aunque el filtro oculte al otro vuelo, sin arrastrar las privadas", () => {
    const a = { ...flight, assignments: [...flight.assignments, assignment("02", "Luis", "privada")] };
    const b = { ...flight, id: "B", assignments: [] };
    const drivers = vuelosPorChofer(new Map([[date, [a, b]]]), f => f.id === "B");
    expect(drivers.map(d => [d.nombre, d.total])).toEqual([["Ana", 1]]);
    expect(drivers[0].dias.get(date)?.[0].flight.id).toBe("B");
  });

  it("incluye vuelos sin nave, sin chofer y con privadas pendientes, salvo las canceladas", () => {
    const reservation = { isPrivate: true, reservationId: "r", reservation: { status: "CONFIRMED" } };
    const drivers = vuelosPorChofer(new Map([[date, [
      { ...flight, pickupGroupId: null, assignments: [] },
      { ...flight, id: "B", pickupGroupId: null, assignments: [assignment("02", null)] },
      { ...flight, id: "C", reservations: [reservation] },
      { ...flight, id: "D", reservations: [{ ...reservation, reservation: { status: "CANCELLED" } }] }
    ]]]));
    expect(drivers.map(d => [d.nombre, d.total])).toEqual([["Sin chofer", 3], ["Ana", 2]]);
    expect(drivers[0].dias.get(date)?.map(r => r.flight.id)).toEqual(["A", "B", "C"]);
  });
});
