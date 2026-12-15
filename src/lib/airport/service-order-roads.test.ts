import { expect, it } from "vitest";
import { distanceMeters } from "../driver/location";
import type { ServiceOrderBlock } from "./service-order";
import { routeServiceOrder } from "./service-order-roads";
import { retiroPaihuen } from "./service-order";

const office = { latitude: -40.1575, longitude: -71.351 };
const address = "Mariano Moreno 829, San Martín de los Andes";
const hotel = { lodging: "Hotel", pickup: { latitude: -40.158, longitude: -71.3546776 } };
const sucursal = { lodging: "Mariano Moreno 829, Calderón, Tiro Federal", pickup: null };
const salida = { direction: "DEPARTURE", manualOrder: false, passengers: [hotel, sucursal] } as ServiceOrderBlock;

it("termina los retiros del centro antes de Villa Pirén al comparar la recorrida completa hasta Chapelco", () => {
  const locations = [
    ["Paihuén", -40.17545, -71.39509], ["Juez del Valle", -40.16192, -71.35739],
    ["Intermonti", -40.15846, -71.35146], ["Sarmiento", -40.15624, -71.34661],
    ["Av. San Martín", -40.15452, -71.34375], ["Villa Pirén", -40.15054, -71.33710],
    ["La Raclette", -40.16138, -71.35002]
  ] as const;
  const passengers = locations.map(([lodging, latitude, longitude]) => ({ lodging, pickup: { latitude, longitude } }));
  const block = { ...salida, passengers } as ServiceOrderBlock;
  const result = routeServiceOrder(block, office, retiroPaihuen);
  expect(result.passengers.map(p => p.lodging)).toEqual([
    "Paihuén", "Juez del Valle", "La Raclette", "Intermonti", "Sarmiento", "Av. San Martín", "Villa Pirén"
  ]);
  const length = (order: ServiceOrderBlock) => {
    expect(order.roadPath?.length, order.roadNote).toBeGreaterThan(1);
    const points = order.roadPath!.map(([latitude, longitude]) => ({ latitude, longitude }));
    expect(distanceMeters(points.at(-1)!, { latitude: -40.08138, longitude: -71.14305 })).toBeLessThan(15);
    return points.slice(1).reduce((sum, point, i) => sum + distanceMeters(points[i], point), 0) / 1000;
  };
  expect(length(result)).toBeCloseTo(31.1, 1);
  expect(length(routeServiceOrder({ ...block, manualOrder: true }, office, retiroPaihuen))).toBeCloseTo(34.3, 1);
});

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

it("JA3182 termina Ramayón antes de Curruhuinca si el total hasta Chapelco casi empata", () => {
  const locations = [
    ["Moreno", -40.16155985, -71.35162469], ["Pata Negra", -40.1567017, -71.3506143],
    ["Turismo", -40.152522, -71.3473996], ["Ramayón 538", -40.15223591, -71.34594667],
    ["Curruhuinca 729", -40.153962, -71.343371], ["Ramayón 840", -40.1551799, -71.3441517]
  ] as const;
  const passengers = locations.map(([lodging, latitude, longitude]) => ({ lodging, pickup: { latitude, longitude } }));
  const block = { ...salida, passengers } as ServiceOrderBlock;
  const start = { latitude: -40.1582659, longitude: -71.3536012 };
  expect(routeServiceOrder(block, start).passengers.map(p => p.lodging)).toEqual([
    "Moreno", "Pata Negra", "Turismo", "Ramayón 538", "Ramayón 840", "Curruhuinca 729"
  ]);
  expect(routeServiceOrder({ ...block, manualOrder: true }, start).passengers).toEqual(passengers);
});
