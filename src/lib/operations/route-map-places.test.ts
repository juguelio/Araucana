import { describe, expect, it } from "vitest";
import { mapPinKey, movementPath, resolveMapPlace, routeProgress, suggestRouteMapPlaces } from "./route-map-places";

describe("lugares del mapa de recorridos", () => {
  it("sugiere la ciudad y el aeropuerto como lugares distintos al escribir Neuquén o NQN", () => {
    const places = ["Neuquén", "Aeropuerto de Neuquén"].map(name => resolveMapPlace(name));
    for (const term of ["neuqu", "Neuquén", "NQN"]) expect(suggestRouteMapPlaces(term)).toEqual(places);
    expect(suggestRouteMapPlaces("Neuquén 123, Mendoza")).toEqual([]);
    expect(suggestRouteMapPlaces("")).toEqual([]);
  });

  it("reúne los alias de una misma ciudad y distingue los destinos terrestres del aeropuerto", () => {
    expect(resolveMapPlace("  nqn  ")).toEqual(resolveMapPlace("Neuquén"));
    expect(resolveMapPlace("S. M. Andes")).toEqual(resolveMapPlace("SAN MARTIN DE LOS ANDES"));
    expect(resolveMapPlace("Aeropuerto NQN")?.key).not.toBe(resolveMapPlace("NQN")?.key);
    expect(resolveMapPlace("CPC")?.key).not.toBe(resolveMapPlace("Cerro Chapelco")?.key);
  });

  it("usa las coordenadas cargadas y conserva los lugares que faltan ubicar", () => {
    const precise = resolveMapPlace("SMA", [-40.163, -71.355]);
    expect(precise?.coords).toEqual([-40.163, -71.355]);
    expect(precise?.key).toEqual(resolveMapPlace("SMA")?.key);
    expect(resolveMapPlace("Otro paraje, Neuquén")?.coords).toBeNull();
    expect(resolveMapPlace("Estación Norte", [91, -52])?.coords).toBeNull();
    expect(resolveMapPlace("  ")).toBeNull();
    expect(resolveMapPlace("Hostería", [-40, -70])?.key).not.toBe(resolveMapPlace("Hostería", [-38, -68])?.key);
  });

  it("distingue dos pines de una localidad y reúne los alias del mismo punto", () => {
    const hotel = resolveMapPlace("NQN", [-38.95, -68.08])!;
    const terminal = resolveMapPlace("Neuquén capital", [-38.95, -68.10])!;
    expect(hotel.key).toBe(terminal.key);
    expect(mapPinKey(hotel)).not.toBe(mapPinKey(terminal));
    expect(mapPinKey(hotel)).toBe(mapPinKey(resolveMapPlace("Neuquén", hotel.coords)!));
  });
});

describe("avance estimado por los tramos del recorrido", () => {
  const from = resolveMapPlace("Origen", [-40, -71])!;
  const stop = resolveMapPlace("Parada", [-39, -71])!;
  const to = resolveMapPlace("Destino", [-39, -70])!;

  it("llega a la parada en su horario y sigue en el sentido del siguiente tramo", () => {
    const path = movementPath({ from, to, start: 0, end: 100, stops: [{ place: stop, at: 80 }] });
    expect(routeProgress(path, 40)).toEqual({ coords: [-39.5, -71], angle: 0 });
    expect(routeProgress(path, 80)).toEqual({ coords: [-39, -71], angle: 90 });
    expect(routeProgress(path, 90)).toEqual({ coords: [-39, -70.5], angle: 90 });
    expect(routeProgress(path, 100)).toBeNull();
  });

  it("respeta la forma del recorrido con paradas sin hora y tolera duplicados en los extremos", () => {
    const path = movementPath({ from, to, start: 0, end: 100, stops: [
      { place: from, at: null }, { place: stop, at: null }, { place: to, at: null },
    ] });
    const first = routeProgress(path, 25);
    const last = routeProgress(path, 75);
    expect(first?.coords[1]).toBe(-71);
    expect(first?.coords[0]).toBeGreaterThan(-40);
    expect(last?.coords[0]).toBe(-39);
    expect(last?.coords[1]).toBeGreaterThan(-71);
  });

  it("sin un segundo horario y punto conocidos no proyecta la posición", () => {
    const path = movementPath({ from, to: resolveMapPlace("Falta ubicar"), start: 0, end: 100, stops: [] });
    expect(routeProgress(path, 25)).toBeNull();
    expect(routeProgress(movementPath({ from, to, start: 0, end: null, stops: [] }), 25)).toBeNull();
  });
});
