import { describe, expect, it } from "vitest";
import { sugerirRecorridoHabitual } from "./recorrido-habitual";
import type { ServiceOrderBlock, ServiceOrderPassenger } from "./service-order";

function parada(lodging: string, lodgingDetail: string | null = null): ServiceOrderPassenger {
  return { code: lodging, name: "Pasajero", lodging, lodgingDetail, pickup: null, seats: 1, document: "",
    referredBy: null, payment: "", paymentMethod: null, amountCents: 0, currency: "ARS", contact: "",
    assignmentId: null, routePosition: null };
}
function orden(passengers: ServiceOrderPassenger[], options: Partial<ServiceOrderBlock> = {}): ServiceOrderBlock {
  const hora = new Date("2026-11-30T16:10:00Z");
  return { passengers, direction: "DEPARTURE", key: "ar", flightId: "ar", flightIds: ["ar"], flights: [],
    vehicle: null, vehicleCount: 0, manualOrder: false, flightNumber: "AR", airline: null, heading: "OUT",
    operationAt: hora, scheduledAt: hora, flightAt: hora, estimatedAt: null, totalCents: 0, ...options };
}

describe("recorrido habitual de salida a Chapelco", () => {
  const oficina = parada("Mariano Moreno 829, Calderón, Tiro Federal");
  const chatelet = parada("Le Châtelet Hotel", "General Villegas 650, Cantera, Centro");
  const latitud = parada("Latitud 40, Cap. Drury 841 · Centro · Hosterias");
  const moreno = parada("Mariano Moreno 701");
  const ruka = parada("Rukalhue", "Juez Del Valle 682 · Centro · Albergues - Hostel");
  const rivadavia = parada("Bernardino Rivadavia 1244, Centro");
  const plaza = parada("Piaza Mayor", "Tte. Cnel. Pérez 1189 · Centro");

  it("traduce las siete paradas de la hoja aunque no tengan pin", () => {
    const papel = [oficina, moreno, ruka, chatelet, latitud, plaza, rivadavia];
    expect(sugerirRecorridoHabitual(orden(papel))).toEqual([oficina, chatelet, latitud, moreno, ruka, rivadavia, plaza]);
    expect(papel[1]).toBe(moreno);
  });

  it("mantiene las paradas desconocidas en su sitio y las reservas de una misma parada en orden estable", () => {
    const otra = parada("Mariano Moreno 7010");
    const repetida = { ...chatelet, code: "otro grupo" };
    expect(sugerirRecorridoHabitual(orden([plaza, otra, chatelet, repetida, oficina])))
      .toEqual([oficina, otra, chatelet, repetida, plaza]);
  });

  it("descarta coincidencias ambiguas, homónimos en otra localidad y propuestas sin cambios", () => {
    const fuera = { ...oficina, pickup: { latitude: -40.76, longitude: -71.64 } };
    expect(sugerirRecorridoHabitual(orden([plaza, fuera, parada("Moreno 829, Villa La Angostura"),
      parada("Latitud 40", "General Villegas 650")]))).toBeNull();
    expect(sugerirRecorridoHabitual(orden([oficina, plaza]))).toBeNull();
  });

  it("respeta los arribos, los traslados privados y las filas todavía sin vehículo en un reparto", () => {
    for (const options of [{ direction: "ARRIVAL" }, { privateOrderId: "privada" }, { vehicleCount: 2 }] as const) {
      expect(sugerirRecorridoHabitual(orden([plaza, oficina], options))).toBeNull();
    }
  });
});
