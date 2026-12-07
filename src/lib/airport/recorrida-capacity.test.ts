import { describe, expect, it } from "vitest";
import { cupoDeRecorrida } from "./recorrida-capacity";

const vuelo = (id: string, pasajeros: number) => ({
  direction: "ARRIVAL",
  pickupGroupId: "recorrida",
  reservations: [{ reservationId: `reserva-${id}`, reservation: { passengerCount: pasajeros, status: "CONFIRMED" } }],
  assignments: [] as Array<{ vehicleId: string; vehicle: { seats: unknown[] } }>
});

describe("cupo de una recorrida", () => {
  it("sin nave se puede seguir vendiendo y se ven los lugares por asignar", () => {
    expect(cupoDeRecorrida([vuelo("a", 55), vuelo("b", 16)])).toMatchObject({
      ocupados: 71,
      capacidad: 0,
      lugaresAsignados: 0,
      naves: 0,
      disponibles: null,
      faltan: 71
    });
  });

  it("marca faltantes sólo cuando los pasajeros superan el cupo", () => {
    const primero = vuelo("a", 18);
    primero.assignments.push({ vehicleId: "bus", vehicle: { seats: Array(30) } });
    const completo = [primero, vuelo("b", 12)];
    expect(cupoDeRecorrida(completo)).toMatchObject({ ocupados: 30, capacidad: 30, faltan: 0 });
    expect(cupoDeRecorrida([primero, vuelo("b", 13)])).toMatchObject({ ocupados: 31, faltan: 1 });
  });
});
