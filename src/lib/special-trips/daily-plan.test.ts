import { describe, expect, it } from "vitest";
import { emptyLeg } from "./data";
import { itineraryByDate, planForDay, readLegs } from "./daily-plan";
import { asignacionesDelDia } from "./dia";

const trip = { serviceDate: new Date("2026-12-30"), endDate: new Date("2027-01-03") };
const stop = (name: string, date: string) => ({ name, date, amount: "" });

describe("recorrido diario de viajes especiales", () => {
  it("ubica las paradas fechadas en orden y solo usa los extremos para la salida y la llegada sin fecha", () => {
    const legs = readLegs([null, { ...emptyLeg, origin: "Bariloche", destination: "Neuquén", points: [
      stop("Angostura", "2026-12-30"), stop("Villa Traful", "2026-12-31"), stop("Aluminé", "2026-12-31"),
      stop("Sin fecha", ""), stop("Caviahue", "2027-01-02"), stop("Fuera de rango", "2027-01-06")
    ] }]);
    const days = itineraryByDate(trip, legs);
    expect([...days].map(([key, day]) => [key, day.places])).toEqual([
      ["2026-12-30", ["Bariloche", "Angostura"]], ["2026-12-31", ["Villa Traful", "Aluminé"]],
      ["2027-01-02", ["Caviahue"]], ["2027-01-03", ["Neuquén"]]
    ]);
    expect(planForDay(days.get("2027-01-01"), [])).toEqual({ places: [], vehicles: [] });
  });

  it("respeta las fechas de cada tramo, la primera salida y los regresos a una misma localidad", () => {
    const days = itineraryByDate(trip, [
      { ...emptyLeg, origin: "A", destination: "B", departure: "2026-12-31T09:00", arrival: "2026-12-31T12:00" },
      { ...emptyLeg, origin: "B", destination: "A", departure: "2026-12-31T15:00", arrival: "2026-12-31T18:00" }
    ]);
    expect([...days]).toEqual([["2026-12-31", { places: ["A", "B", "A"], departure: "09:00" }]]);
  });

  it("no inventa fechas para las escalas de texto libre ni para los extremos de tramos intermedios", () => {
    const days = itineraryByDate(trip, [
      { ...emptyLeg, origin: "A", destination: "B", stops: "Parador\nCentro" },
      { ...emptyLeg, origin: "C", destination: "D" }
    ]);
    expect([...days.values()].map(day => day.places)).toEqual([["A"], ["D"]]);
    expect(readLegs({})).toEqual([]);
  });

  it("muestra una vez cada nave por día y respeta los cambios a medianoche argentina", () => {
    const first = { vehicleId: "a", vehicle: { name: "Sprinter", internalNumber: "12" },
      startsAt: new Date("2026-12-30T09:00-03:00"), endsAt: new Date("2027-01-01T00:00-03:00") };
    const second = { vehicleId: "b", vehicle: { name: "Combi azul", internalNumber: null },
      startsAt: new Date("2026-12-31T23:55-03:00"), endsAt: new Date("2027-01-02T12:00-03:00") };
    const units = [first, first, second];
    expect(planForDay(undefined, asignacionesDelDia(units, "2026-12-31"), true).vehicles).toEqual(["Int. 12", "Combi azul"]);
    expect(planForDay(undefined, asignacionesDelDia(units, "2026-12-31")).vehicles).toEqual(["Sprinter · Int. 12", "Combi azul"]);
    expect(planForDay(undefined, asignacionesDelDia(units, "2027-01-01")).vehicles).toEqual(["Combi azul"]);
  });
});
