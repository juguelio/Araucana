import { dayRange, localDateKey, type BoardArea } from "./day-board";

export type MapPlace = { key: string; name: string; coords: [number, number] | null };
export type MapVehicle = { id: string; label: string };

export type MapCrewUnit = {
  id: string;
  vehicle: MapVehicle;
  driver: { id: string; label: string } | null;
  extra?: boolean;
};

export type MapAssignment = {
  serviceId: string;
  units: MapCrewUnit[];
  sharedFlightIds?: string[];
  privateReservationId?: string;
  ascentSlot?: string;
  descent?: boolean;
};

export type MapMovement = {
  assignment?: MapAssignment;
  specialTripVersion?: string;
  id: string;
  serviceKey: string;
  title: string;
  href: string;
  area: BoardArea;
  from: MapPlace | null;
  to: MapPlace | null;
  stops: { place: MapPlace; at: number | null }[];
  start: number | null;
  end: number | null;
  firstDay: string;
  lastDay: string;
  stayThrough?: number;
  serviceLastDay?: string;
  partiallyAssigned?: boolean;
  vehicles: MapVehicle[];
  noPassengers: boolean;
  estimated: boolean;
};

/** El turno puede incluir esperas en destino y varios tramos del mismo viaje. */
export type MapDuty = {
  serviceKey: string;
  title: string;
  href: string;
  vehicle: MapVehicle;
  start: number;
  end: number;
  origin: MapPlace | null;
};

export type MapData = { from: number; until: number; movements: MapMovement[]; duties: MapDuty[] };

export type VehiclePosition = {
  vehicle: MapVehicle;
  place: MapPlace | null;
  arrival: MapMovement | null;
  moving: MapMovement | null;
  busyUntil: number | null;
  next: MapDuty | null;
  uncertain: boolean;
  /** Lugar proyectado cuando termine el turno en curso. */
  releasePlace: MapPlace | null;
};

export type MapSnapshot = {
  positions: VehiclePosition[];
  moving: MapMovement[];
  upcoming: MapMovement[];
  unassigned: MapMovement[];
  incomplete: MapMovement[];
  itineraries: Map<string, MapMovement[]>;
};

function timed(movement: MapMovement): movement is MapMovement & { start: number; end: number } {
  return movement.start !== null && movement.end !== null && movement.start < movement.end;
}

function positionAt(vehicle: MapVehicle, movements: MapMovement[], duties: MapDuty[], at: number, day: string): VehiclePosition {
  const active = duties.filter(duty => duty.start <= at && at < duty.end);
  const next = duties.find(duty => duty.start > at) ?? null;
  const moving = movements.filter(m => timed(m) && m.start <= at && at < m.end);
  const arrivals = movements.filter(m => m.end !== null && m.end <= at && (m.start === null || m.start < m.end));
  const last = arrivals.reduce<MapMovement | null>((latest, m) => !latest || m.end! > latest.end! ? m : latest, null);

  // Una guardia sin recorridos, un relevo parcial o una salida sin llegada
  // invalidan la ubicación anterior. Un arribo posterior la establece otra vez.
  const lastEnd = last?.end ?? -Infinity;
  const unresolved = movements.some(m => {
    if (timed(m) || m.firstDay > day || (m.end !== null && m.end <= at && m.start === null)) return false;
    const first = +dayRange(m.firstDay).from;
    const after = +dayRange(m.lastDay).to;
    const matching = duties.filter(d => d.serviceKey === m.serviceKey && d.start < after && d.end > first);
    const earliest = m.start ?? Math.max(first, matching.length ? Math.min(...matching.map(d => d.start)) : first);
    const latest = m.end ?? Math.min(after, matching.length ? Math.max(...matching.map(d => d.end)) : after);
    return earliest <= at && lastEnd < latest;
  });
  const unknownDuty = duties.some(duty => duty.start <= at && duty.end > lastEnd &&
    !movements.some(m => m.serviceKey === duty.serviceKey &&
      ((m.start !== null && m.start < duty.end && m.start >= duty.start) ||
       (m.end !== null && m.end > duty.start && m.end <= duty.end))));
  const ambiguousArrival = last !== null && arrivals.some(m => m.id !== last.id && m.end === last.end && m.to?.key !== last.to?.key);
  const conflict = new Set(active.map(d => d.serviceKey)).size > 1 || moving.length > 1 || ambiguousArrival;
  const uncertain = conflict || unresolved || unknownDuty;
  const place = !moving.length && !uncertain ? last?.to ?? null : null;
  let releasePlace = place;
  for (const duty of active) {
    const remaining = movements.filter(m => m.serviceKey === duty.serviceKey && (m.end === null || m.end > at) &&
      (m.start === null || m.start < duty.end) && (m.end === null || m.end <= duty.end));
    if (remaining.length) {
      releasePlace = remaining.every(timed) ? remaining.sort((a, b) => b.end - a.end)[0].to : null;
    }
  }
  return {
    vehicle, place, arrival: last, moving: moving.length === 1 && !conflict ? moving[0] : null,
    busyUntil: active.length ? Math.max(...active.map(duty => duty.end)) : null,
    next, uncertain, releasePlace
  };
}

export function projectRouteMap(data: MapData, at: number): MapSnapshot {
  const day = localDateKey(new Date(at));
  const vehicles = new Map<string, { vehicle: MapVehicle; movements: MapMovement[]; duties: MapDuty[] }>();
  function itinerary(vehicle: MapVehicle) {
    let entry = vehicles.get(vehicle.id);
    if (!entry) {
      entry = { vehicle, movements: [], duties: [] };
      vehicles.set(vehicle.id, entry);
    }
    return entry;
  }
  const moving: MapMovement[] = [];
  const upcoming: MapMovement[] = [];
  const unassigned: MapMovement[] = [];
  const incomplete: MapMovement[] = [];
  const itineraries = new Map<string, MapMovement[]>();
  const endDay = localDateKey(new Date(data.until - 1));
  for (const m of data.movements) {
    const legs = itineraries.get(m.serviceKey);
    if (legs) legs.push(m);
    else itineraries.set(m.serviceKey, [m]);
    for (const vehicle of m.vehicles) itinerary(vehicle).movements.push(m);
    if (timed(m) && m.start <= at && at < m.end) moving.push(m);
    if (m.start !== null && m.start > at && m.start < data.until) upcoming.push(m);
    const visibleDay = m.firstDay <= day && day <= m.lastDay;
    const staying = m.end !== null && m.end <= at && m.stayThrough !== undefined && at < m.stayThrough;
    if (!m.vehicles.length && (visibleDay || staying || (m.firstDay > day && m.firstDay <= endDay))) {
      unassigned.push(m);
    }
    if (visibleDay && (!timed(m) || !m.from?.coords || !m.to?.coords)) incomplete.push(m);
  }
  for (const d of data.duties) itinerary(d.vehicle).duties.push(d);
  const positions = Array.from(vehicles.values(), ({ vehicle, movements, duties }) =>
    positionAt(vehicle, movements, duties.sort((a, b) => a.start - b.start || a.end - b.end), at, day));
  const byStart = (a: MapMovement, b: MapMovement) => (a.start ?? Infinity) - (b.start ?? Infinity) || a.title.localeCompare(b.title, "es");
  return { positions, moving: moving.sort(byStart), upcoming: upcoming.sort(byStart), unassigned: unassigned.sort(byStart), incomplete, itineraries };
}

/** Compara itinerarios completos. Una espera entre dos tramos del mismo especial también ocupa la nave. */
export function onwardOptions(position: VehiclePosition, snapshot: MapSnapshot, at: number) {
  const options: { movement: MapMovement; reviewTransfer: boolean }[] = [];
  if (position.uncertain || !position.place || position.moving || position.releasePlace?.key !== position.place.key) return options;
  const availableAt = Math.max(at, position.busyUntil ?? at);
  const services = new Set(snapshot.unassigned.map(m => m.serviceKey));
  for (const key of services) {
    const legs = snapshot.itineraries.get(key)!;
    if (!legs.every(timed)) continue;
    const sorted = [...legs].sort((a, b) => a.start - b.start);
    if (sorted.some((leg, i) => i > 0 && sorted[i - 1].end > leg.start)) continue;
    // Los relevos dividen el itinerario en tramos que se pueden cubrir por separado.
    let first: (typeof sorted)[number] | null = null;
    for (const [i, leg] of sorted.entries()) {
      if (leg.vehicles.length || leg.partiallyAssigned) continue;
      first ??= leg;
      const following = sorted[i + 1];
      if (following && !following.vehicles.length && !following.partiallyAssigned) continue;
      const withinDutyGap = first.start >= availableAt && (!position.next || leg.end <= position.next.start);
      const knownFinish = following || !leg.serviceLastDay || leg.serviceLastDay <= localDateKey(new Date(leg.end));
      if (first.from?.key === position.place.key && leg.to && withinDutyGap && knownFinish) {
        options.push({ movement: first, reviewTransfer: !!position.next && leg.to.key !== position.next.origin?.key });
      }
      first = null;
    }
  }
  return options;
}
