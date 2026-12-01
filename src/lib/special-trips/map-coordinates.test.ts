import { describe, expect, it } from "vitest";
import { emptyLeg, legSchema, type TripCoordinates } from "./data";
import { canSaveTripPoints, prepareLegMapForEdit } from "./map-coordinates";

const coord = (lat: number, lng: number): TripCoordinates => [lat, lng];
const named = (label: string, latitude: number, longitude: number) => ({ label, location: { lat: latitude, lng: longitude } });
const historic = {
  ...emptyLeg, origin: "SMA", destination: "Quinta del Sol", observations: { order: 5 },
  points: [{ name: "Puente", date: "2026-12-05", amount: "45" }],
  mapPoints: [
    named("Salida", -40.1, -71.3), named("Mirador", -40.2, -71.2),
    named("Puente", -40.3, -71.1), named("Cuesta", -40.4, -71.0), named("Quinta", -40.5, -70.9)
  ]
};

describe("coordenadas propias de un tramo", () => {
  it("valida y conserva los pines de los tres tipos de lugar en el JSON guardado", () => {
    const leg = {
      ...emptyLeg, originPoint: [0, 180], destinationPoint: null,
      points: [{ name: "Lugar", date: "", amount: "", point: [-90, 0] }]
    };
    expect(legSchema.parse(JSON.parse(JSON.stringify(leg)))).toEqual(leg);
    expect(legSchema.safeParse({ ...leg, originPoint: [91, 0] }).success).toBe(false);
    expect(legSchema.safeParse({ ...leg, destinationPoint: [0, -181] }).success).toBe(false);
    expect(legSchema.safeParse({ ...leg, points: [{ ...leg.points[0], point: [-35] }] }).success).toBe(false);
  });

  it("al editar conserva los puntos que sólo estaban en el mapa, en su orden y con sus datos", () => {
    const edited = prepareLegMapForEdit(legSchema.parse(historic));
    expect(edited).toMatchObject({
      originPoint: [-40.1, -71.3], destinationPoint: [-40.5, -70.9],
      mapPoints: historic.mapPoints, observations: historic.observations,
      points: [
        { name: "Mirador", point: [-40.2, -71.2] },
        { name: "Puente", point: [-40.3, -71.1], date: "2026-12-05", amount: "45" },
        { name: "Cuesta", point: [-40.4, -71.0] }
      ]
    });
    expect(prepareLegMapForEdit(edited)).toBe(edited);
    const reordered = { ...edited, origin: "Nuevo origen", originPoint: null, points: [...edited.points!].reverse() };
    expect(prepareLegMapForEdit(legSchema.parse(reordered))).toEqual(reordered);
  });

  it("una corrección parcial no suprime los demás pines antiguos ni los recupera al borrar", () => {
    const prepared = prepareLegMapForEdit({ ...historic, destination: "Nuevo destino", destinationPoint: coord(-39, -68) });
    expect(prepared.destinationPoint).toEqual([-39, -68]);
    expect(prepared.points?.map(p => p.name)).toEqual(["Mirador", "Puente", "Cuesta"]);
    const renamed = { ...prepared, points: [{ ...prepared.points![0], name: "Nueva parada", point: null }] };
    expect(prepareLegMapForEdit(legSchema.parse(renamed)).points).toEqual(renamed.points);
    const removed = { ...renamed, points: [] };
    expect(prepareLegMapForEdit(legSchema.parse(removed)).points).toEqual([]);
    expect(legSchema.parse(removed).mapPoints).toEqual(historic.mapPoints);
  });

  it("mantiene las coordenadas de lugares homónimos sin atribuir arbitrariamente una fecha a uno de ellos", () => {
    const prepared = prepareLegMapForEdit(legSchema.parse({
      ...historic, points: [{ name: "Estancia", date: "2026-12-05", amount: "45" }],
      mapPoints: [
        named("Salida", -40.1, -71.3), named("Estancia", -40.2, -71.2),
        named("Estancia", -40.3, -71.1), named("Destino", -40.4, -71.0)
      ]
    }));
    expect(prepared.points).toEqual([
      { name: "Estancia", point: null, date: "2026-12-05", amount: "45" },
      { name: "Estancia", point: [-40.2, -71.2], date: "", amount: "" },
      { name: "Estancia", point: [-40.3, -71.1], date: "", amount: "" }
    ]);
  });

  it("permite editar viajes importados que excedían las 50 paradas sin truncar ni aumentar las filas", () => {
    const many = Array.from({ length: 52 }, (_, i) => named(`P${i}`, -40, -71));
    const old = legSchema.parse({ ...emptyLeg, origin: "A", destination: "B", mapPoints: [named("A", -39, -70), ...many, named("B", -41, -72)] });
    const textOnly = legSchema.parse({ ...emptyLeg, origin: "C", destination: "D", stops: many.map(p => p.label).join("\n") });
    const edit = { ...prepareLegMapForEdit(old), destination: "Nuevo destino", destinationPoint: coord(-41, -71) };
    expect(edit.points).toHaveLength(52);
    expect(legSchema.safeParse(edit).success).toBe(true);
    expect(canSaveTripPoints([prepareLegMapForEdit(textOnly), edit], [old, textOnly])).toBe(true);
    expect(canSaveTripPoints([edit], null)).toBe(false);
    expect(canSaveTripPoints([{ ...edit, points: [...edit.points!, edit.points![0]] }], [old])).toBe(false);
    expect(canSaveTripPoints([edit, edit], [old])).toBe(false);
  });
});
