import { tituloDeNave } from "@/lib/fleet/titulo-de-nave";
import { legSchema, pointsForLeg, type Leg } from "./data";
import { departureDay } from "./itinerary";
import { claveDe, ultimoDia } from "./rango";

type Trip = { serviceDate: Date; endDate: Date | null };
type Day = { places: string[]; departure: string };
type Vehicle = { name: string; internalNumber: string | null };

export function readLegs(value: unknown): Leg[] {
  return Array.isArray(value) ? value.flatMap(item => legSchema.safeParse(item).data ?? []) : [];
}

/** Las paradas usan la fecha local cargada. Solo los extremos sin fecha heredan los límites del viaje. */
export function itineraryByDate(trip: Trip, legs: Leg[]) {
  const start = claveDe(trip.serviceDate);
  const end = claveDe(ultimoDia(trip));
  const days = new Map<string, Day>();
  function add(date: string, place: string, departure = "") {
    if (date < start || date > end) return;
    const day = days.get(date) ?? { places: [], departure: "" };
    if (place && day.places.at(-1) !== place) day.places.push(place);
    if (!day.departure && /^([01]\d|2[0-3]):[0-5]\d$/.test(departure)) day.departure = departure;
    days.set(date, day);
  }
  legs.forEach((leg, index) => {
    const day = departureDay(leg) || (index === 0 ? start : "");
    add(day, leg.origin, leg.departure.slice(11, 16));
    const entry = days.get(day);
    if (entry && leg.departureDate && !entry.departure) entry.departure = "A definir";
    if (leg.legKind === "outing") {
      add(day, leg.destination);
      add(leg.arrival.slice(0, 10) || day, leg.origin);
      return;
    }
    for (const point of pointsForLeg(leg)) add(point.date, point.name);
    add(leg.arrival.slice(0, 10) || (leg.legKind ? day : index === legs.length - 1 ? end : ""), leg.destination);
  });
  return days;
}

function vehicleLabel(vehicle: Vehicle, compact: boolean) {
  const number = vehicle.internalNumber?.trim();
  if (number && compact) return "Int. " + number;
  const name = tituloDeNave(vehicle);
  return number && vehicle.name.trim() !== number ? name + " · Int. " + number : name;
}

export function planForDay(day: Day | undefined, assignments: { vehicleId: string; vehicle: Vehicle }[], compact = false) {
  const vehicles = new Map(assignments.map(a => [a.vehicleId, a.vehicle]));
  return {
    places: day?.places ?? [],
    vehicles: Array.from(vehicles.values(), vehicle => vehicleLabel(vehicle, compact))
  };
}
