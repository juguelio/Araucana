import { describe, expect, it, vi } from "vitest";
import { rideContext } from "@/lib/traveler/review-crew";

vi.mock("./actions", () => ({ guardarEquipoExcursion: vi.fn() }));

const date = new Date("2026-12-11T18:00:00Z");
const unit = (id: string) => ({
  driver: { id, name: "Chofer " + id, email: id + "@example.test" },
  vehicle: { id, name: "Combi " + id, internalNumber: id, licensePlate: null }
});
const ride: Parameters<typeof rideContext>[0] = {
  id: "reserva", boardingStop: null, dropoffStop: null, route: { from: "Origen", to: "Destino" },
  seat: null, airportDetails: null, chapelcoDetails: null, chapelcoStops: [],
  schedule: { ...unit("1"), departureAt: date, extraUnits: [unit("2")] }
};

describe("equipo mostrado junto a la reseña", () => {
  it("usa el vehículo del asiento y su chofer cuando la salida se dividió", () => {
    expect(rideContext({ ...ride, seat: { vehicleId: "2" } }, []).crew).toMatchObject([
      { driver: "Chofer 2", vehicle: "Combi 2 · Interno 2" }
    ]);
    expect(rideContext(ride, []).crew).toEqual([]);
    expect(rideContext({ ...ride, seat: { vehicleId: "ya-no-asignado" } }, []).crew).toEqual([]);
  });

  it("conserva la fecha local del cerro y muestra subida y bajada por separado", () => {
    const fromRun = (direction: string, id: string) => ({ run: { id, direction, sequence: 1, vehicleDuty: unit(id) } });
    const result = rideContext({ ...ride, chapelcoDetails: { serviceDate: new Date("2026-12-11T00:00:00Z"), ascentSlot: "09:00" },
      chapelcoStops: [fromRun("DOWN", "3"), fromRun("UP", "2"), fromRun("UP", "2")] }, []);
    expect(result.when).toContain("11 dic 2026");
    expect(result.crew.map(line => [line.source, line.driver])).toEqual([["Subida", "Chofer 2"], ["Bajada", "Chofer 3"]]);
  });

  it("muestra las unidades de la orden de aeropuerto sin tomar las de la salida pública", () => {
    const airport = { direction: "ARRIVAL", flightNumber: "AR1234", serviceDate: date, flight: { scheduledAt: date }, assignment: null };
    const order = [{ source: "Orden de servicio", driverId: "luz", vehicleId: "17", driver: "Luz", vehicle: "Interno 17" }];
    const result = rideContext({ ...ride, airportDetails: airport }, order);
    expect(result.title).toContain("AR1234");
    expect(result.when).toContain("15:00");
    expect(result.crew).toEqual(order);
    expect(rideContext({ ...ride, airportDetails: airport }, []).crew).toEqual([]);
  });
});
