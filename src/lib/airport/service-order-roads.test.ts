import { expect, it } from "vitest";
import { distanceMeters } from "../driver/location";
import type { ServiceOrderBlock } from "./service-order";
import { routeServiceOrder } from "./service-order-roads";

it("va de Los Helechos a Georg Miciu por el camino corto entre retiros", () => {
  const losHelechos = { latitude: -40.147996, longitude: -71.344711 };
  const georgMiciu = { latitude: -40.13665671, longitude: -71.29241666 };
  const block = {
    direction: "DEPARTURE",
    manualOrder: true,
    passengers: [
      { lodging: "Los Helechos", pickup: losHelechos },
      { lodging: "Georg Miciu", pickup: georgMiciu }
    ]
  } as ServiceOrderBlock;

  const result = routeServiceOrder(block, null);
  const path = result.roadPath?.map(([latitude, longitude]) => ({ latitude, longitude })) ?? [];
  const arrival = path.findIndex(point => distanceMeters(point, georgMiciu) < 12);
  expect(arrival, result.roadNote).toBeGreaterThan(0);
  expect(distanceMeters(path[0], losHelechos)).toBeLessThan(12);
  const leg = path.slice(0, arrival + 1);
  const lengthMeters = leg.slice(1).reduce((sum, point, i) => sum + distanceMeters(leg[i], point), 0);

  // El tramo por el barrio mide 6,9 km; la vuelta por Elordi y Koessler sumaba 7,5 km.
  expect(lengthMeters).toBeGreaterThan(6500);
  expect(lengthMeters).toBeLessThan(7100);
});
