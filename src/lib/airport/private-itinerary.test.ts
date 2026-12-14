import { describe, expect, it } from "vitest";
import { emptyLeg, type Leg } from "@/lib/special-trips/data";
import { privatePassengerCount, privateTransferSchema } from "./private-transfer";
import { privateItineraryError, privateItinerarySchema, privateLegLabel, privateLegs, privateRoute, linkPrivateItinerary } from "./private-itinerary";

const stops = [{ destination: "Hotel", passengers: 1 }, { destination: "Bariloche", passengers: 2 }];
const outing: Leg = { ...emptyLeg, legKind: "outing", originMode: "auto", origin: "otro", destination: "Cerro Catedral", departureDate: "2030-08-11" };
const transfer: Leg = { ...outing, legKind: "transfer", destination: "Villa Traful", departureDate: "2030-08-12" };

describe("tramos entre vuelos privados", () => {
  it("conserva los tramos previos al vuelo al editar el retiro y controla el horario de la partida", () => {
    const before = { ...transfer, origin: "Neuquén", originMode: "manual" as const, beforeFlight: true as const,
      departureDate: undefined, departure: "2030-08-10T08:10" };
    const legs = linkPrivateItinerary("DEPARTURE", stops, [before, outing], "2030-08-10");
    expect(legs[0].origin).toBe("Neuquén");
    expect(legs[1].origin).toBe("Aeropuerto Chapelco");
    expect(privateItineraryError(legs, "2030-08-10T11:00")).toBeUndefined();
    expect(privateItineraryError(legs, "2030-08-10T08:10")).toMatch(/anterior al vuelo/);
  });

  it("mantiene la base de un paseo y cambia de base con un traslado sin agregar pasajeros", () => {
    const route = privateRoute("ARRIVAL", stops, [outing, transfer, { ...outing, departureDate: "2030-08-13" }], "2030-08-10");
    const saved = privateTransferSchema.parse({ stops, itinerary: route.slice(1) });
    expect(privatePassengerCount(saved.stops)).toBe(3);
    expect(privateLegs(saved.itinerary!).map(leg => leg.origin)).toEqual(["Bariloche", "Bariloche", "Villa Traful"]);
    expect(privateLegLabel(saved.itinerary![0])).toContain("Paseo · Bariloche → Cerro Catedral → Bariloche");
  });

  it("el origen corregido de un paseo se conserva en su regreso sin cambiar la base", () => {
    const route = privateRoute("DEPARTURE", stops, [{ ...outing, originMode: "manual", origin: "Junín" }, transfer], "2030-08-10");
    expect(route[2].origin).toEqual("Aeropuerto Chapelco");
    expect(privateLegLabel(privateItinerarySchema.parse(route.slice(1))[0])).toContain("Junín → Cerro Catedral → Junín");
  });

  it("admite hora exacta o día sin hora y rechaza fechas vacías o tramos de vuelta", () => {
    const timed = { ...outing, departureDate: undefined, departure: "2030-08-11T08:10" };
    expect(privateItinerarySchema.safeParse([timed, transfer]).success).toBe(true);
    for (const invalid of [{ ...outing, departureDate: undefined }, { ...outing, departure: timed.departure },
      { ...outing, destination: " " }, { ...outing, legKind: "return" }, { ...timed, departure: timed.departure + "Z" }]) {
      expect(privateItinerarySchema.safeParse([invalid]).success).toBe(false);
    }
  });

  it("respeta el orden de los vuelos y los horarios conocidos aunque haya una parada sin hora", () => {
    const check = (legs: Leg[]) => privateItineraryError(legs, "2030-08-11T09:30", "2030-08-12T20:15");
    expect(check([outing, transfer])).toBeUndefined();
    expect(check([transfer, outing])).toMatch(/anterior/);
    expect(check([outing, { ...transfer, departureDate: undefined, departure: "2030-08-11T08:10" }])).toMatch(/anterior/);
    expect(check([{ ...transfer, departureDate: undefined, departure: "2030-08-12T20:15" }])).toMatch(/vuelta/);
  });
});
