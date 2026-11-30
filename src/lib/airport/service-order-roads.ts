import network from "./data/sma-road-network.json";
import { streetNetwork } from "./road-routing";
import type { ServiceOrderBlock } from "./service-order";

const roads = streetNetwork(network.points, network.segments);
// Acceso vehicular frente al edificio de la terminal, sobre el circuito de mano única.
const terminal = roads.snap({ latitude: -40.08138, longitude: -71.14305 })!;

export function routeServiceOrder(block: ServiceOrderBlock, office: { latitude: number; longitude: number } | null,
  priority: (p: ServiceOrderBlock["passengers"][number]) => boolean = () => false): ServiceOrderBlock {
  if (!block.passengers.length) return block;
  const stops = block.passengers.map(passenger => ({
    passenger, stop: passenger.pickup && roads.snap(passenger.pickup)
  }));
  const missing = stops.filter(row => !row.stop);
  const fallback = (reason: string) => ({ ...block, roadNote: reason + " Se conserva el orden previo." });
  if (missing.length) return fallback("Falta ubicar en la red vial: " + missing.map(row => row.passenger.lodging).join(", ") + ".");
  const pending = stops.map(row => ({ passenger: row.passenger, stop: row.stop! }));
  const departure = block.direction === "DEPARTURE";
  const fixed = block.manualOrder || Boolean(block.privateOrderId);
  let current = terminal;
  if (departure) {
    const origin = office && !priority(pending[0].passenger) ? roads.snap(office) : pending[0].stop;
    if (!origin) return fallback("La oficina queda fuera de la red vial local.");
    current = origin;
  }
  const roadPath = [current.point];
  const passengers: ServiceOrderBlock["passengers"] = [];
  const uncertain: number[] = [];
  while (pending.length) {
    const preferred = pending.filter(row => priority(row.passenger) === departure);
    const candidates = fixed ? pending.slice(0, 1) : preferred.length ? preferred : pending;
    const leg = roads.nearest(current, candidates.map(row => row.stop));
    if (!leg) return fallback("No se encontró un camino habilitado para completar la recorrida.");
    const next = candidates[leg.index];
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
