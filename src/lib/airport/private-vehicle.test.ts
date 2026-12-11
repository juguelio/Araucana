import { describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";
import { airportVehicleBusy } from "./private-vehicle";

/**
 * Los vuelos del tablero de aeropuerto (#35): una partida ocupa la combi desde que arranca la
 * recorrida hasta el despegue; un arribo, desde antes de aterrizar hasta terminar el reparto.
 * Cuando la misma nave enlaza un traslado privado con un vuelo regular, las dos ventanas pueden
 * solaparse sin que sea un cruce: deja a unos y recoge a otros.
 */
const at = (time: string, day = "2032-12-08") => new Date(`${day}T${time}:00-03:00`);

type Run = {
  id: string;
  pickupGroupId: string | null;
  direction: "DEPARTURE" | "ARRIVAL";
  scheduledAt: Date;
  estimatedAt: Date | null;
  pickupStartInitialAt: Date | null;
  pickupStartOverrideAt: Date | null;
};

const salida = (id: string, pickup: string, departure: string): Run =>
  ({ id, pickupGroupId: null, direction: "DEPARTURE", scheduledAt: at(departure), estimatedAt: null, pickupStartInitialAt: null, pickupStartOverrideAt: at(pickup) });
const arribo = (id: string, landing: string): Run =>
  ({ id, pickupGroupId: null, direction: "ARRIVAL", scheduledAt: at(landing), estimatedAt: null, pickupStartInitialAt: null, pickupStartOverrideAt: null });

/** Sólo se usa `findMany`; el resto de la transacción no hace falta para esta decisión. */
function txCon(assignments: { privateReservationId: string | null; flight: Run }[]) {
  return { airportVehicleAssignment: { findMany: async () => assignments } } as unknown as Prisma.TransactionClient;
}

// Caso de la captura del cliente: la combi deja a los pasajeros del privado a las 09:45 y
// recoge a los del arribo regular de las 11:35. Antes se bloqueaba la segunda asignación.
const privadoDeSalida = salida("vuelo-privado", "09:45", "12:25");
const regularDeArribo = arribo("vuelo-regular", "11:35");

describe("airportVehicleBusy", () => {
  it("no marca cruce cuando el privado sale primero y el regular llega después", async () => {
    const tx = txCon([{ privateReservationId: "reserva-privada", flight: privadoDeSalida }]);
    expect(await airportVehicleBusy(tx, "nave-1", [regularDeArribo], false)).toBe(false);
  });

  it("no marca cruce cuando el regular sale primero y el privado llega después", async () => {
    const tx = txCon([{ privateReservationId: null, flight: privadoDeSalida }]);
    expect(await airportVehicleBusy(tx, "nave-1", [regularDeArribo], true)).toBe(false);
  });

  it("marca cruce si la recorrida del privado arranca después del aterrizaje", async () => {
    const privadoTarde = salida("vuelo-privado", "13:00", "15:30");
    const tx = txCon([{ privateReservationId: "reserva-privada", flight: privadoTarde }]);
    expect(await airportVehicleBusy(tx, "nave-1", [regularDeArribo], false)).toBe(true);
  });

  it("marca cruce entre dos regulares que se superponen", async () => {
    const otroRegular = arribo("otro-regular", "12:15");
    const tx = txCon([{ privateReservationId: null, flight: otroRegular }]);
    expect(await airportVehicleBusy(tx, "nave-1", [regularDeArribo], false)).toBe(true);
  });

  it("marca cruce si es el mismo vuelo", async () => {
    const tx = txCon([{ privateReservationId: null, flight: regularDeArribo }]);
    expect(await airportVehicleBusy(tx, "nave-1", [regularDeArribo], false)).toBe(true);
  });
});
