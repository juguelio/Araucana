import { describe, expect, it } from "vitest";
import { streetNetwork } from "./road-routing";
import { routeServiceOrder } from "./service-order-roads";
import type { ServiceOrderBlock } from "./service-order";

describe("circulación de la combi", () => {
  const points = [[0, 0], [0, .001], [.001, .001], [.001, 0]];
  const loop = streetNetwork(points, [[0,1,0],[1,2,0],[2,3,0],[3,0,0]]);
  it("da la vuelta a la manzana y avisa si la puerta está enfrente", () => {
    const start = loop.snap({latitude: -.0001, longitude: .0008})!;
    const end = loop.snap({latitude: .0001, longitude: .0002})!;
    expect(loop.nearest(start, [end])?.path.slice(0,4)).toEqual([points[1], points[2], points[3], points[0]]);
    expect(start.uncertain).toBe(false);
    expect(end.uncertain).toBe(true);
  });
  it("elige primero la parada alcanzable más cercana por calle", () => {
    const pin = (longitude: number) => loop.snap({latitude: -.0001, longitude})!;
    const result = loop.nearest(pin(.0005), [pin(.00049), pin(.0008)]);
    expect(result?.index).toBe(1);
  });
  it("mide todos los destinos en metros sobre el camino elegido, incluso cuando se rutea por tiempo", () => {
    const network = streetNetwork([
      [0,-.001], [0,0], [0,.002], [.001,0], [.001,.002], [0,.003], [.004,.004], [.004,.006]
    ], [[0,1,0,20], [1,2,0,10], [1,3,0,60], [3,4,0,60], [4,2,0,60], [2,5,0,20], [6,7,0,20]]);
    const pin = (latitude: number, longitude: number) => network.snap({ latitude, longitude })!;
    const origin = pin(0, -.0005);
    const end = pin(0, .0025);
    const stops = [end, pin(0, -.00025), end, pin(.004, .005)];
    expect(network.distances(origin, stops, "meters")).toEqual([255, 21.25, 255, Infinity]);
    expect(network.distances(origin, stops, "seconds")).toEqual([477, 21.25, 477, Infinity]);
    expect(network.distances(end, [origin], "meters")).toEqual([Infinity]);
  });
  it("elige manos opuestas según la vereda de una calle de doble mano", () => {
    const road = streetNetwork(points, [[0,1,1]]);
    const snap = (latitude: number) => road.snap({latitude, longitude: .0005})!;
    expect(snap(.0001).edge).not.toBe(snap(-.0001).edge);
    expect(snap(.0001).uncertain).toBe(false);
  });
  const block = { passengers: [
    { lodging: "Patagonia Plaza", pickup: { latitude: -40.158, longitude: -71.3546776 } },
    { lodging: "Centro", pickup: { latitude: -40.1575, longitude: -71.351 } }
  ], manualOrder: true } as ServiceOrderBlock;
  for (const direction of ["ARRIVAL", "DEPARTURE"] as const) {
    it("conecta el centro con la terminal y conserva el orden manual en " + direction, () => {
      const result = routeServiceOrder({ ...block, direction }, null);
      expect(result.roadPath?.length, result.roadNote).toBeGreaterThan(100);
      expect(result.passengers).toEqual(block.passengers);
    });
  }
  it("sigue por la curva de la RN40 junto a Vega Maipú cuando va del centro al aeropuerto", () => {
    const result = routeServiceOrder({ ...block, direction: "DEPARTURE" }, null);
    expect(result.roadPath).toContainEqual([-40.118972, -71.233425]);
    expect(result.roadPath).not.toContainEqual([-40.126846, -71.226021]);
  });
  it("entra al barrio cuando hay un retiro en Lago Pulmarí", () => {
    const pickup = { latitude: -40.12687, longitude: -71.22602 };
    const passengers = [...block.passengers, { ...block.passengers[0], lodging: "Lago Pulmarí", pickup }];
    const result = routeServiceOrder({ ...block, passengers, direction: "DEPARTURE" }, null);
    expect(result.passengers).toEqual(passengers);
    expect(result.roadPath?.some(([lat, lon]) =>
      Math.hypot((lat - pickup.latitude) * 111000, (lon - pickup.longitude) * 85000) < 10
    )).toBe(true);
  });
  it("conserva todos los pasajeros y avisa si falta un pin", () => {
    const passengers = block.passengers.map(p => ({ ...p, pickup: null }));
    const result = routeServiceOrder({ ...block, passengers }, null);
    expect(result.passengers).toEqual(passengers);
    expect(result.roadNote).toContain("Falta ubicar");
    expect(result.roadPath).toBeUndefined();
  });
});
