import network from "./data/sma-road-network.json";
import { distanceMeters } from "../driver/location";
import { minimumDistanceOrder } from "./open-route";
import { airportSearchBounds, airportSearchLocality, normalizePlaceText } from "./place-search-area";
import { streetNetwork, type RoadStop } from "./road-routing";
import type { PickupCoords } from "./route-order";
import type { ServiceOrderBlock, ServiceOrderPassenger } from "./service-order";

const roads = streetNetwork(network.points, network.segments);
// Acceso vehicular frente al edificio de la terminal, sobre el circuito de mano única.
const terminal = roads.snap({ latitude: -40.08138, longitude: -71.14305 })!;

// Referencias de barrio que acompañan al domicilio de la sucursal en las hojas de San Martín.
const barriosDeLaSucursal = new Set(["calderon", "tiro federal", "centro"]);

function retirosEnSucursal(passengers: ServiceOrderPassenger[], office: PickupCoords | null, address: string) {
  const [street, ...locality] = address.split(",").map(normalizePlaceText);
  const local = locality.includes(normalizePlaceText(airportSearchLocality));
  return passengers.filter(p => {
    if (office && p.pickup) {
      const meters = distanceMeters(office, p.pickup);
      if (meters < 1) return true;
      // Un pin cerca puede corresponder a la puerta de enfrente. Exigir también el domicilio.
      if (meters > 75) return false;
    }
    if (p.pickup && !office) {
      const { north, south, west, east } = airportSearchBounds;
      if (p.pickup.latitude < south || p.pickup.latitude > north || p.pickup.longitude < west || p.pickup.longitude > east) return false;
    }
    const [door, ...context] = (p.lodgingDetail || p.lodging).split(/[,·]/).map(normalizePlaceText);
    return door === street && context.every(part => locality.includes(part) || (local && barriosDeLaSucursal.has(part)));
  });
}

type Pickup = { passenger: ServiceOrderPassenger; stop: RoadStop };

function orderDeparture(pickups: Pickup[], origin: RoadStop, priority: (p: ServiceOrderPassenger) => boolean) {
  const boarding: Pickup[] = [];
  const doors = new Map<string, { stop: RoadStop; pickups: Pickup[]; priority: boolean }>();
  for (const pickup of pickups) {
    const { stop } = pickup;
    if (stop.edge === origin.edge && stop.fraction === origin.fraction) {
      boarding.push(pickup);
      continue;
    }
    // Dos reservas en la misma puerta suben juntas, en el orden que tienen en la hoja.
    const key = `${stop.edge}:${stop.fraction}`;
    const door = doors.get(key) ?? { stop, pickups: [], priority: false };
    door.pickups.push(pickup);
    door.priority ||= priority(pickup.passenger);
    doors.set(key, door);
  }
  const groups = [...doors.values()];
  if (groups.length <= 1) return [...boarding, ...groups.flatMap(group => group.pickups)];
  const stops = groups.map(group => group.stop);
  // Se puntúan los mismos caminos que verá el chofer. La salida hacia la primera puerta y
  // el acceso a Chapelco usan las vías principales; entre pasajeros se traza por metros.
  const fromStart = roads.distances(origin, stops, boarding.length ? "meters" : "seconds");
  const toAirport = stops.map(stop => roads.distances(stop, [terminal], "seconds")[0]);
  const between = groups.map(group => {
    const distances = roads.distances(group.stop, stops, "meters");
    // Todos los retiros prioritarios de Paihuén preceden a los demás.
    return distances.map((meters, i) => !group.priority && groups[i].priority ? Infinity : meters);
  });
  const order = minimumDistanceOrder(fromStart, between, toAirport);
  return order && [...boarding, ...order.flatMap(i => groups[i].pickups)];
}

export function routeServiceOrder(block: ServiceOrderBlock, office: PickupCoords | null,
  priority: (p: ServiceOrderPassenger) => boolean = () => false, officeAddress?: string): ServiceOrderBlock {
  if (!block.passengers.length) return block;
  const departure = block.direction === "DEPARTURE";
  const fixed = block.manualOrder || Boolean(block.privateOrderId);
  if (departure && !fixed && officeAddress && !block.passengers.some(priority)) {
    const boarding = new Set(retirosEnSucursal(block.passengers, office, officeAddress));
    if (boarding.size) {
      const atOffice = [...boarding];
      office ??= atOffice.find(p => p.pickup)?.pickup ?? null;
      block = { ...block, passengers: [
        ...atOffice.map(p => office ? { ...p, pickup: office } : p),
        ...block.passengers.filter(p => !boarding.has(p))
      ] };
    }
  }
  const stops = block.passengers.map(passenger => ({
    passenger, stop: passenger.pickup && roads.snap(passenger.pickup)
  }));
  const missing = stops.filter(row => !row.stop);
  const fallback = (reason: string) => ({ ...block, roadNote: reason + " Se conserva el orden previo." });
  if (missing.length) return fallback("Falta ubicar en la red vial: " + missing.map(row => row.passenger.lodging).join(", ") + ".");
  let pending = stops.map(row => ({ passenger: row.passenger, stop: row.stop! }));
  let current = terminal;
  if (departure) {
    const origin = office && !priority(pending[0].passenger) ? roads.snap(office) : pending[0].stop;
    if (!origin) return fallback("La oficina queda fuera de la red vial local.");
    current = origin;
    if (!fixed) {
      const ordered = orderDeparture(pending, origin, priority);
      if (!ordered) return fallback("No se encontró un camino habilitado para completar la recorrida hasta la terminal.");
      pending = ordered;
    }
  }
  const roadPath = [current.point];
  const passengers: ServiceOrderBlock["passengers"] = [];
  const uncertain: number[] = [];
  while (pending.length) {
    let candidates = pending.slice(0, 1);
    if (!departure && !fixed) {
      const preferred = pending.filter(row => !priority(row.passenger));
      candidates = preferred.length ? preferred : pending;
    }
    const betweenPassengers = passengers.length > 0;
    const metric = betweenPassengers && candidates.length === 1 ? "meters" : "seconds";
    const choice = roads.nearest(current, candidates.map(row => row.stop), metric);
    if (!choice) return fallback("No se encontró un camino habilitado para completar la recorrida.");
    const next = candidates[choice.index];
    const leg = betweenPassengers && candidates.length > 1
      ? roads.nearest(current, [next.stop], "meters")
      : choice;
    if (!leg) return fallback("No se encontró un camino habilitado para completar la recorrida.");
    pending.splice(pending.indexOf(next), 1);
    roadPath.push(...leg.path);
    passengers.push(next.passenger);
    current = next.stop;
    if (current.uncertain) uncertain.push(passengers.length);
  }
  if (departure) {
    const leg = roads.nearest(current, [terminal]);
    if (!leg) return fallback("No se encontró un camino habilitado hasta la terminal.");
    roadPath.push(...leg.path);
  }
  return { ...block, passengers, roadPath, roadNote: uncertain.length
    ? "Confirmar el lado de ascenso o descenso en las paradas " + uncertain.join(", ") + "."
    : undefined };
}
