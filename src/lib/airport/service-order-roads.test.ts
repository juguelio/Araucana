import { expect, it } from "vitest";
import { distanceMeters } from "../driver/location";
import type { ServiceOrderBlock } from "./service-order";
import { routeServiceOrder } from "./service-order-roads";

const office = { latitude: -40.1575, longitude: -71.351 };
const address = "Mariano Moreno 829, San Martín de los Andes";
const hotel = { lodging: "Hotel", pickup: { latitude: -40.158, longitude: -71.3546776 } };
const sucursal = { lodging: "Mariano Moreno 829, Calderón, Tiro Federal", pickup: null };
const salida = { direction: "DEPARTURE", manualOrder: false, passengers: [hotel, sucursal] } as ServiceOrderBlock;

it("sube a todos los pasajeros de la sucursal antes de recorrer los hoteles, incluso si cargaron sólo la dirección", () => {
  const otroRetiro = { lodging: "Agencia", lodgingDetail: address, pickup: { latitude: office.latitude, longitude: office.longitude + 0.00008 } };
  const block = { ...salida, passengers: [...salida.passengers, otroRetiro] } as ServiceOrderBlock;
  const result = routeServiceOrder(block, office, undefined, address);
  expect(result.passengers.map(p => p.lodging)).toEqual([sucursal.lodging, "Agencia", "Hotel"]);
  expect(result.roadPath?.length, result.roadNote).toBeGreaterThan(1);
  expect(result.passengers.slice(0, 2).map(p => p.pickup)).toEqual([office, office]);
  expect(sucursal.pickup).toBeNull();
});

it("reconoce la dirección configurada aun sin pin de oficina y conserva las otras paradas si falta el trazado", () => {
  const block = { ...salida, passengers: [
    { lodging: "Roca 500, Villa La Angostura", pickup: null }, hotel, { lodging: "Roca 500", pickup: null }
  ] } as ServiceOrderBlock;
  const result = routeServiceOrder(block, null, undefined, "Roca 500, San Martín de los Andes");
  expect(result.passengers.map(p => p.lodging)).toEqual(["Roca 500", "Roca 500, Villa La Angostura", "Hotel"]);
  expect(result.roadNote).toContain("Falta ubicar");
});

it("parte de la oficina sin agregar pasajeros cuando nadie sube allí", () => {
  const block = { ...salida, passengers: [hotel] } as ServiceOrderBlock;
  const result = routeServiceOrder(block, office, undefined, address);
  expect(result.passengers).toEqual([hotel]);
  const origin = result.roadPath?.[0];
  expect(origin, result.roadNote).toBeDefined();
  expect(distanceMeters({ latitude: origin![0], longitude: origin![1] }, office)).toBeLessThan(75);
});

it("distingue la puerta de la sucursal de otra altura en la misma cuadra", () => {
  const otraPuerta = { lodging: "Mariano Moreno 827", pickup: { ...office, longitude: office.longitude + 0.00008 } };
  const block = { ...salida, passengers: [otraPuerta, sucursal] } as ServiceOrderBlock;
  const result = routeServiceOrder(block, office, undefined, address);
  expect(result.passengers.map(p => p.lodging)).toEqual([sucursal.lodging, otraPuerta.lodging]);
  expect(result.passengers[1].pickup).toEqual(otraPuerta.pickup);
});

it("respeta un origen especial, la secuencia manual, los privados y los arribos", () => {
  for (const block of [salida, { ...salida, manualOrder: true }, { ...salida, privateOrderId: "privado" },
    { ...salida, direction: "ARRIVAL" as const }]) {
    const result = routeServiceOrder(block, office, p => block === salida && p.lodging === "Hotel", address);
    expect(result.passengers).toEqual(salida.passengers);
  }
});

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
