import { Prisma } from "@prisma/client";
import { z } from "zod";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { normalizePlaceText } from "@/lib/airport/place-search-area";
import { privateStopsSchema } from "@/lib/airport/private-transfer";
import { AIRPORT_PICKUP_LEAD_MINUTES } from "@/lib/airport/pickup-start";
import { AEROPUERTO_CHAPELCO } from "@/lib/airport/route-order";
import { airportServiceWindow, ARRIVAL_DROP_OFF_MINUTES, ARRIVAL_WAIT_MINUTES } from "@/lib/airport/service-window";
import { chapelcoActiveReservationStatuses, CHAPELCO_BOOKING_MODE } from "@/lib/chapelco/constants";
import { prisma } from "@/lib/db/prisma";
import { normalizeRouteSheetStops } from "@/lib/driver/route-sheet";
import { legSchema, localDateTime, pointsForLeg } from "@/lib/special-trips/data";
import { claveDe, ultimoDia, whereSolapa } from "@/lib/special-trips/rango";
import { dayRange, localDateKey, shiftDateKey, type BoardArea } from "./day-board";
import { resolveMapPlace } from "./route-map-places";
import type { MapData, MapMovement, MapPlace, MapVehicle } from "./route-map";

const vehicleSelect = { id: true, name: true, internalNumber: true } as const;
type Vehicle = Prisma.VehicleGetPayload<{ select: typeof vehicleSelect }>;
const mapVehicle = (v: Vehicle): MapVehicle => ({
  id: v.id, label: v.internalNumber && v.internalNumber !== v.name ? `Int. ${v.internalNumber} · ${v.name}` : v.name
});
const activeReservation = { status: { not: "CANCELLED" } };
const routeSelect = {
  id: true, routeId: true, departureAt: true, arrivalAt: true,
  route: { select: { from: true, to: true, stops: true } },
  vehicle: { select: vehicleSelect }, extraUnits: { select: { vehicle: { select: vehicleSelect } } },
  _count: { select: { reservations: { where: activeReservation } } }
} satisfies Prisma.ScheduleSelect;
const tripSelect = {
  id: true, client: true, legs: true, serviceDate: true, endDate: true,
  assignments: { select: { startsAt: true, endsAt: true, vehicle: { select: vehicleSelect } } }
} satisfies Prisma.SpecialTripSelect;
const flightSelect = {
  id: true, direction: true, number: true, pickupGroupId: true, scheduledAt: true, estimatedAt: true,
  pickupStartInitialAt: true, pickupStartOverrideAt: true,
  assignments: { select: { vehicle: { select: vehicleSelect }, privateReservationId: true } },
  reservations: { where: { isPrivate: true, reservation: activeReservation }, select: { reservationId: true, privateStops: true } },
  _count: { select: { reservations: { where: { isPrivate: false, reservation: activeReservation } } } }
} satisfies Prisma.FlightSelect;
const chapelcoDaySelect = {
  id: true, routeId: true, serviceDate: true, status: true,
  vehicleDuties: { where: { status: "ACTIVE" }, select: { id: true, vehicle: { select: vehicleSelect } } },
  runs: { where: { status: { notIn: ["CANCELLED", "CANCELED"] } }, select: { id: true, vehicleDutyId: true, direction: true, ascentSlot: true } }
} satisfies Prisma.ChapelcoOperationDaySelect;

type Schedule = Prisma.ScheduleGetPayload<{ select: typeof routeSelect }>;
type Trip = Prisma.SpecialTripGetPayload<{ select: typeof tripSelect }>;
type Flight = Prisma.FlightGetPayload<{ select: typeof flightSelect }>;
type ChapelcoDay = Prisma.ChapelcoOperationDayGetPayload<{ select: typeof chapelcoDaySelect }>;

// Los instantes en Prisma/Postgres se guardan en UTC. Una fecha de Chapelco a las 00:00Z
// representa una jornada argentina cuyo inicio real son las 03:00Z.
async function relevantServices(from: Date, until: Date) {
  const excludedFlights = Prisma.join([...VUELOS_QUE_NO_SE_OFRECEN]);
  const firstDay = localDateKey(from);
  const afterDay = localDateKey(until);
  // Los tramos guardan hora de pared argentina o chilena. Un día de margen
  // cubre el cambio de fecha entre zonas. La proyección usa los instantes exactos.
  const firstLegDay = shiftDateKey(firstDay, -1);
  const afterLegDay = shiftDateKey(afterDay, 1);
  return prisma.$queryRaw<{ area: BoardArea; id: string }[]>`
    WITH flight_times AS (
      SELECT f.id, f."pickupGroupId", f.direction, f."scheduledAt", COALESCE(f."estimatedAt", f."scheduledAt") AS effective,
             COALESCE(f."pickupStartOverrideAt", f."pickupStartInitialAt",
                      f."scheduledAt" - ${AIRPORT_PICKUP_LEAD_MINUTES} * interval '1 minute') AS pickup
      FROM "Flight" f
      WHERE f.status NOT IN ('CANCELLED', 'CANCELED', 'DIVERTED') AND f.source <> 'RETIRADO' AND f.number NOT IN (${excludedFlights})
        AND (EXISTS (SELECT FROM "AirportVehicleAssignment" a WHERE a."flightId" = f.id)
          OR EXISTS (SELECT FROM "AirportReservationDetails" d JOIN "Reservation" r ON r.id = d."reservationId"
                     WHERE d."flightId" = f.id AND r.status <> 'CANCELLED'))
    ), flight_windows AS (
      SELECT f.*,
        CASE WHEN direction = 'DEPARTURE' THEN pickup ELSE effective - ${ARRIVAL_WAIT_MINUTES} * interval '1 minute' END AS start_time,
        CASE WHEN direction <> 'DEPARTURE' THEN effective + ${ARRIVAL_DROP_OFF_MINUTES} * interval '1 minute'
             WHEN effective > pickup THEN effective WHEN "scheduledAt" > pickup THEN "scheduledAt"
             ELSE pickup + ${AIRPORT_PICKUP_LEAD_MINUTES} * interval '1 minute' END AS end_time
      FROM flight_times f
    ), shared_windows AS (
      SELECT id, MIN(start_time) OVER shared AS start_time, MAX(end_time) OVER shared AS end_time,
             "pickupGroupId"
      FROM flight_windows f
      WHERE EXISTS (SELECT FROM "AirportVehicleAssignment" a WHERE a."flightId" = f.id AND a."privateReservationId" IS NULL)
         OR EXISTS (SELECT FROM "AirportReservationDetails" d JOIN "Reservation" r ON r.id = d."reservationId"
                    WHERE d."flightId" = f.id AND NOT d."isPrivate" AND r.status <> 'CANCELLED')
      WINDOW shared AS (PARTITION BY "pickupGroupId", CASE WHEN "pickupGroupId" IS NULL THEN id END, direction)
    ), assignments(area, id, vehicle, starts, ends) AS (
      SELECT 'RUTA', s.id, s."vehicleId", s."departureAt", s."arrivalAt" FROM "Schedule" s
        WHERE s.status NOT IN ('CANCELLED', 'CANCELED')
      UNION ALL
      SELECT 'RUTA', s.id, u."vehicleId", s."departureAt", s."arrivalAt" FROM "ScheduleUnit" u
        JOIN "Schedule" s ON s.id = u."scheduleId" WHERE s.status NOT IN ('CANCELLED', 'CANCELED')
      UNION ALL
      SELECT 'ESPECIAL', a."tripId", a."vehicleId", a."startsAt", a."endsAt" FROM "SpecialTripAssignment" a
        JOIN "SpecialTrip" t ON t.id = a."tripId" WHERE t.status NOT IN ('CANCELLED', 'CANCELED')
      UNION ALL
      SELECT 'CHAPELCO', d.id, a."vehicleId", d."serviceDate" + interval '3 hours', d."serviceDate" + interval '27 hours'
        FROM "ChapelcoVehicleDuty" a JOIN "ChapelcoOperationDay" d ON d.id = a."operationDayId"
        WHERE a.status = 'ACTIVE' AND d.status NOT IN ('CANCELLED', 'CANCELED')
      UNION ALL
      SELECT 'AEROPUERTO', f.id, a."vehicleId", f.start_time, f.end_time FROM shared_windows f
        LEFT JOIN "AirportVehicleAssignment" a ON a."flightId" = f.id AND a."privateReservationId" IS NULL
      UNION ALL
      SELECT 'AEROPUERTO', f.id, a."vehicleId", f.start_time, f.end_time FROM flight_windows f
        JOIN "AirportReservationDetails" d ON d."flightId" = f.id AND d."isPrivate"
        JOIN "Reservation" r ON r.id = d."reservationId" AND r.status <> 'CANCELLED'
        LEFT JOIN "AirportVehicleAssignment" a ON a."privateReservationId" = r.id AND a."flightId" = f.id
    ), neighbors AS (
      SELECT area, id, DENSE_RANK() OVER (PARTITION BY vehicle, area ORDER BY ends DESC) AS priority
      FROM assignments WHERE vehicle IS NOT NULL AND ends <= ${from}
      UNION ALL
      SELECT area, id, DENSE_RANK() OVER (PARTITION BY vehicle, area ORDER BY starts ASC)
      FROM assignments WHERE vehicle IS NOT NULL AND starts >= ${until}
    ), chosen AS (
      SELECT area, id FROM neighbors WHERE priority = 1
      UNION SELECT area, id FROM assignments WHERE starts < ${until} AND ends > ${from}
    )
    SELECT area, id FROM chosen
    UNION SELECT 'AEROPUERTO', peer.id FROM chosen c JOIN shared_windows f ON c.area = 'AEROPUERTO' AND f.id = c.id
      JOIN shared_windows peer ON peer."pickupGroupId" = f."pickupGroupId"
    UNION SELECT 'ESPECIAL', t.id FROM "SpecialTrip" t
      WHERE t.status NOT IN ('CANCELLED', 'CANCELED')
        AND (t."serviceDate" >= ${afterDay}::date OR COALESCE(t."endDate", t."serviceDate") < ${firstDay}::date)
        AND EXISTS (
          SELECT FROM jsonb_array_elements(CASE WHEN jsonb_typeof(t.legs) = 'array' THEN t.legs ELSE '[]'::jsonb END) leg
          HAVING MIN(LEFT(COALESCE(NULLIF(leg->>'departure', ''), NULLIF(leg->>'arrival', '')), 10)) < ${afterLegDay}
             AND MAX(LEFT(COALESCE(NULLIF(leg->>'arrival', ''), NULLIF(leg->>'departure', '')), 10)) >= ${firstLegDay}
        )
  `;
}

const sanMartin = () => resolveMapPlace("San Martín de los Andes");
const airportPlace = () => resolveMapPlace("Aeropuerto Chapelco", [AEROPUERTO_CHAPELCO.latitude, AEROPUERTO_CHAPELCO.longitude]);
const hill = () => resolveMapPlace("Cerro Chapelco");

function addMovementWithDuties(data: MapData, movement: MapMovement) {
  data.movements.push(movement);
  if (movement.start === null || movement.end === null) return;
  for (const vehicle of movement.vehicles) {
    data.duties.push({
      vehicle, serviceKey: movement.serviceKey, title: movement.title, href: movement.href,
      start: movement.start, end: movement.end, origin: movement.from
    });
  }
}

function addSchedule(data: MapData, schedule: Schedule, canOpenRouteDetail: boolean) {
  const start = +schedule.departureAt;
  const end = +schedule.arrivalAt;
  const allStops = normalizeRouteSheetStops(schedule.route.stops).flatMap(stop => {
    const coords: [number, number] | null = stop.latitude !== null && stop.longitude !== null ? [stop.latitude, stop.longitude] : null;
    const place = resolveMapPlace(stop.name, coords);
    const time = stop.minutes !== null ? start + stop.minutes * 60_000 : null;
    return place ? [{ place, at: time !== null && time >= start && time <= end ? time : null }] : [];
  });
  const endpoint = (name: string, at: number, last: boolean) => {
    const place = resolveMapPlace(name);
    const candidates = allStops.filter(stop => stop.place.coords && (stop.place.key === place?.key ||
      normalizePlaceText(stop.place.name) === normalizePlaceText(name)));
    const match = candidates.find(stop => stop.at === at) ?? (last ? candidates.at(-1) : candidates[0]);
    return match?.place ?? place;
  };
  const from = endpoint(schedule.route.from, start, false);
  const to = endpoint(schedule.route.to, end, true);
  const key = `ruta-${schedule.id}`;
  const firstDay = localDateKey(schedule.departureAt);
  const boardAnchor = encodeURIComponent(schedule.vehicle ? `ruta-${schedule.routeId}-${schedule.departureAt.toISOString()}` : key);
  const boardQuery = new URLSearchParams({ date: firstDay, salida: schedule.id });
  const href = canOpenRouteDetail ? `/admin/rutas/${schedule.routeId}/salidas/${schedule.id}` : `/admin/salidas-del-dia?${boardQuery}#${boardAnchor}`;
  addMovementWithDuties(data, {
    id: key, serviceKey: key, area: "RUTA", href,
    title: `${schedule.route.from} → ${schedule.route.to}`, start, end, from, to,
    stops: allStops.filter(stop => stop.place.key !== from?.key && stop.place.key !== to?.key),
    firstDay, lastDay: localDateKey(schedule.arrivalAt),
    vehicles: [...(schedule.vehicle ? [schedule.vehicle] : []), ...schedule.extraUnits.map(u => u.vehicle)].map(mapVehicle),
    noPassengers: schedule._count.reservations === 0, estimated: false
  });
}

// Los mapPoints históricos vienen de importaciones: los nombres y las coordenadas
// se guardaron con dos convenciones. Este lector no transforma el JSON del viaje.
const savedPointSchema = z.object({
  name: z.string().optional(), label: z.string().optional(),
  location: z.object({
    latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional(),
    lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional()
  }).nullish()
});

function readSavedPoint(input: unknown) {
  const result = savedPointSchema.safeParse(input);
  if (!result.success) return null;
  const { name, label, location } = result.data;
  const lat = location?.latitude ?? location?.lat;
  const lng = location?.longitude ?? location?.lng;
  const place = resolveMapPlace(name || label || "", lat !== undefined && lng !== undefined ? [lat, lng] : null);
  return place ? { place, coordinateLabel: !name && !!label && lat !== undefined && lng !== undefined } : null;
}

function legPlaces(leg: ReturnType<typeof legSchema.parse> | null) {
  const saved = Array.isArray(leg?.mapPoints) ? leg.mapPoints.map(readSavedPoint) : [];
  const used = new Set<MapPlace>();
  function matching(name: string | undefined, last = false) {
    const normalized = name && resolveMapPlace(name);
    const matches = saved.filter(p => p && normalized && (p.place.key === normalized.key ||
      normalizePlaceText(p.place.name) === normalizePlaceText(normalized.name)));
    return (last ? matches.at(-1) : matches[0])?.place;
  }
  function endpoint(name: string | undefined, last: boolean) {
    const byName = matching(name, last);
    const edge = last ? (saved.length > 1 ? saved.at(-1) : null) : saved[0];
    if (byName) {
      used.add(byName);
      return byName;
    }
    // En la forma antigua «Salida» y «Estancia» son etiquetas del punto
    // ordenado, aunque en el formulario el destino tenga un nombre más preciso.
    if (edge && (!name || (edge.coordinateLabel && saved.length > 1))) {
      used.add(edge.place);
      return name ? resolveMapPlace(name, edge.place.coords) : edge.place;
    }
    return name ? resolveMapPlace(name) : null;
  }
  const from = endpoint(leg?.origin, false);
  const to = endpoint(leg?.destination, true);
  const points = (leg ? pointsForLeg(leg) : []).map(p => matching(p.name) ?? resolveMapPlace(p.name)).filter((p): p is MapPlace => p !== null);
  const otherSaved = saved.flatMap(p => p && !used.has(p.place) ? [p.place] : []);
  const stops = (points.length ? points : otherSaved)
    .filter(p => p.key !== from?.key && p.key !== to?.key)
    .map(place => ({ place, at: null }));
  return { from, to, stops };
}

function addSpecialTrip(data: MapData, trip: Trip) {
  const serviceKey = `especial-${trip.id}`;
  const href = `/admin/viajes-especiales/${trip.id}`;
  const raw = Array.isArray(trip.legs) && trip.legs.length ? trip.legs : [null];
  const legs = raw.map(value => {
    const parsed = legSchema.safeParse(value);
    const leg = parsed.success ? parsed.data : null;
    const start = leg?.departure ? localDateTime(leg.departure, leg.zone) : null;
    const end = leg?.arrival ? localDateTime(leg.arrival, leg.arrivalZone ?? leg.zone) : null;
    return { leg, start, end };
  });
  const movements = legs.map(({ leg, start, end }, index): MapMovement => {
    const places = legPlaces(leg);
    const previous = legs[index - 1]?.end;
    const next = legs[index + 1]?.start;
    const tripLastDay = claveDe(ultimoDia(trip));
    const knownStart = start ? localDateKey(start) : previous ? localDateKey(previous) : claveDe(trip.serviceDate);
    const knownEnd = end ? localDateKey(end) : next ? localDateKey(next) : tripLastDay;
    const firstDay = !start && end && knownStart > knownEnd ? knownEnd : knownStart;
    const lastDay = !end && start && knownEnd < knownStart ? knownStart : knownEnd;
    // El turno puede cubrir sólo la ida o una parte del viaje. Una asignación parcial
    // sigue siendo ocupación, pero no prueba qué nave completará ese tramo. Cuando
    // sólo existe fecha, la carga de especiales mide cobertura por día (08–20 por defecto).
    const covering = trip.assignments.filter(a => {
      const coversStart = start ? a.startsAt <= start && start < a.endsAt : localDateKey(a.startsAt) <= firstDay;
      const coversEnd = end ? a.startsAt < end && a.endsAt >= end : localDateKey(new Date(+a.endsAt - 1)) >= lastDay;
      return coversStart && coversEnd;
    });
    const overlaps = trip.assignments.some(a =>
      a.startsAt < (end ?? dayRange(lastDay).to) && a.endsAt > (start ?? dayRange(firstDay).from));
    const vehicles = new Map(covering.map(a => [a.vehicle.id, mapVehicle(a.vehicle)]));
    return {
      ...places, id: `${serviceKey}-${index}`, serviceKey, area: "ESPECIAL",
      title: trip.client, href, start: start?.getTime() ?? null, end: end?.getTime() ?? null,
      firstDay, lastDay, serviceLastDay: tripLastDay, vehicles: [...vehicles.values()],
      partiallyAssigned: !vehicles.size && overlaps, noPassengers: false, estimated: false
    };
  });
  for (const [index, movement] of movements.entries()) {
    if (movement.end === null || !movement.to) continue;
    const next = movements[index + 1];
    if (next?.from?.key === movement.to.key && next.start !== null && next.start > movement.end) {
      movement.stayThrough = next.start;
    } else if (!next && trip.endDate && claveDe(trip.endDate) > localDateKey(new Date(movement.end))) {
      movement.stayThrough = +dayRange(claveDe(trip.endDate)).to;
    }
  }
  data.movements.push(...movements);
  for (const a of trip.assignments) {
    const firstLeg = movements.find(m => m.vehicles.some(v => v.id === a.vehicle.id) &&
      (m.start === null || m.start >= +a.startsAt) && (m.end === null || m.end <= +a.endsAt));
    data.duties.push({
      vehicle: mapVehicle(a.vehicle), serviceKey, title: trip.client, href,
      start: +a.startsAt, end: +a.endsAt, origin: firstLeg?.from ?? null
    });
  }
}

function addFlights(data: MapData, flights: Flight[]) {
  const groups = new Map<string, Flight[]>();
  for (const flight of flights) {
    // Los privados tienen un recorrido y una nave por reserva. Una combi del
    // traslado compartido no cubre un privado que sigue pendiente de asignación.
    const departing = flight.direction === "DEPARTURE";
    const window = airportServiceWindow(flight);
    for (const reservation of flight.reservations) {
      const key = `privado-${reservation.reservationId}`;
      const stops = privateStopsSchema.safeParse(reservation.privateStops);
      const places = stops.success ? stops.data.flatMap(stop => resolveMapPlace(stop.destination, stop.point) ?? []) : [];
      const vehicles = flight.assignments.filter(a => a.privateReservationId === reservation.reservationId).map(a => mapVehicle(a.vehicle));
      addMovementWithDuties(data, {
        id: key, serviceKey: key, area: "AEROPUERTO", title: `Traslado privado · ${flight.number}`,
        href: `/admin/aeropuerto?date=${localDateKey(flight.scheduledAt)}#vuelo-${flight.id}`,
        from: departing ? places[0] ?? null : airportPlace(), to: departing ? airportPlace() : places.at(-1) ?? null,
        stops: (departing ? places.slice(1) : places.slice(0, -1)).map(place => ({ place, at: null })),
        start: +window.startsAt, end: +window.endsAt, firstDay: localDateKey(window.startsAt), lastDay: localDateKey(window.endsAt),
        vehicles, noPassengers: false, estimated: true
      });
    }
    if (!flight._count.reservations && !flight.assignments.some(a => !a.privateReservationId)) continue;
    const key = flight.pickupGroupId ? `vuelta-${flight.pickupGroupId}-${flight.direction}` : `vuelo-${flight.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(flight);
  }
  for (const [key, group] of groups) {
    const flight = group[0];
    const windows = group.map(airportServiceWindow);
    const start = Math.min(...windows.map(w => +w.startsAt));
    const end = Math.max(...windows.map(w => +w.endsAt));
    const departing = flight.direction === "DEPARTURE";
    const vehicles = new Map(group.flatMap(f => f.assignments.filter(a => !a.privateReservationId).map(a => [a.vehicle.id, mapVehicle(a.vehicle)] as const)));
    addMovementWithDuties(data, {
      id: key, serviceKey: key, area: "AEROPUERTO", title: `Traslado · ${group.map(f => f.number).join(" / ")}`,
      href: `/admin/aeropuerto?date=${localDateKey(flight.scheduledAt)}#vuelo-${flight.id}`,
      from: departing ? sanMartin() : airportPlace(), to: departing ? airportPlace() : sanMartin(), stops: [],
      start, end, firstDay: localDateKey(new Date(start)), lastDay: localDateKey(new Date(end)),
      vehicles: [...vehicles.values()], noPassengers: group.every(f => f._count.reservations === 0), estimated: true
    });
  }
}

type ChapelcoDemand = { serviceDate: Date; ascentSlot: string; reservation: { routeId: string | null } };

function addChapelco(data: MapData, days: ChapelcoDay[], bookings: ChapelcoDemand[]) {
  const byKey = new Map<string, { day?: ChapelcoDay; slots: Set<string>; date: string }>();
  function entry(routeId: string, date: Date) {
    const dateKey = claveDe(date);
    const key = `chapelco-${routeId}-${dateKey}`;
    if (!byKey.has(key)) byKey.set(key, { date: dateKey, slots: new Set() });
    return byKey.get(key)!;
  }
  for (const day of days) entry(day.routeId, day.serviceDate).day = day;
  for (const b of bookings) if (b.reservation.routeId) entry(b.reservation.routeId, b.serviceDate).slots.add(b.ascentSlot);

  for (const [serviceKey, { day, slots, date }] of byKey) {
    if (day && ["CANCELLED", "CANCELED"].includes(day.status)) continue;
    const { from, to } = dayRange(date);
    const href = `/admin/chapelco?date=${date}`;
    const vehicleDuties = day?.vehicleDuties ?? [];
    if (!slots.size && !vehicleDuties.length) continue;
    for (const duty of vehicleDuties) {
      data.duties.push({ serviceKey, href, title: "Jornada Chapelco", vehicle: mapVehicle(duty.vehicle), start: +from, end: +to, origin: null });
    }

    const runs = day?.runs.filter(r => vehicleDuties.some(d => d.id === r.vehicleDutyId)) ?? [];
    const common = {
      serviceKey, area: "CHAPELCO" as const, href, firstDay: date, lastDay: date, stops: [],
      end: null, noPassengers: !slots.size, estimated: false
    };
    for (const run of runs) {
      const up = run.direction === "UP";
      const duty = vehicleDuties.find(d => d.id === run.vehicleDutyId)!;
      const start = up && run.ascentSlot ? localDateTime(`${date}T${run.ascentSlot}`, "America/Argentina/Salta") : null;
      data.movements.push({
        ...common, id: `${serviceKey}-${run.id}`, title: up ? "Ascenso a Chapelco" : "Descenso de Chapelco",
        start: start?.getTime() ?? null, vehicles: [mapVehicle(duty.vehicle)],
        from: up ? sanMartin() : hill(), to: up ? hill() : sanMartin()
      });
    }
    for (const slot of slots) {
      if (runs.some(r => r.direction === "UP" && r.ascentSlot === slot)) continue;
      const start = localDateTime(`${date}T${slot}`, "America/Argentina/Salta");
      data.movements.push({
        ...common, id: `${serviceKey}-slot-${slot}`, title: "Ascenso a Chapelco", start: start?.getTime() ?? null,
        from: sanMartin(), to: hill(), vehicles: []
      });
    }
    const unused = vehicleDuties.filter(d => !runs.some(r => r.vehicleDutyId === d.id));
    if (unused.length) {
      data.movements.push({ ...common, title: "Jornada Chapelco", id: `${serviceKey}-jornada`, from: null, to: null,
        start: null, vehicles: unused.map(d => mapVehicle(d.vehicle)) });
    }
  }
}

export async function cargarMapaDeRecorridos(dateKey: string, canOpenRouteDetail = true): Promise<MapData> {
  const first = shiftDateKey(dateKey, -3);
  const after = shiftDateKey(dateKey, 4);
  const from = dayRange(first).from;
  const until = dayRange(after).from;
  const firstDay = new Date(`${first}T00:00:00Z`);
  const afterDay = new Date(`${after}T00:00:00Z`);
  // Postgres envía los servicios de la ventana y sólo el vecino de cada área por
  // nave a cada lado. Así una nave que quedó afuera hace meses conserva su destino.
  const services = await relevantServices(from, until);
  const ids = (area: BoardArea) => services.filter(r => r.area === area).map(r => r.id);
  const [schedules, trips, flights, chapelcoDays, chapelcoBookings] = await Promise.all([
    prisma.schedule.findMany({ where: { id: { in: ids("RUTA") } }, select: routeSelect }),
    prisma.specialTrip.findMany({
      where: { status: { notIn: ["CANCELLED", "CANCELED"] }, OR: [
        whereSolapa(firstDay, afterDay), { id: { in: ids("ESPECIAL") } }
      ] }, select: tripSelect
    }),
    prisma.flight.findMany({ where: { id: { in: ids("AEROPUERTO") }, source: { not: "RETIRADO" }, status: { notIn: ["CANCELLED", "CANCELED", "DIVERTED"] } },
      select: flightSelect, orderBy: [{ scheduledAt: "asc" }, { id: "asc" }] }),
    prisma.chapelcoOperationDay.findMany({
      where: { route: { bookingMode: CHAPELCO_BOOKING_MODE, specialType: "CHAPELCO" },
        OR: [{ serviceDate: { gte: firstDay, lt: afterDay } }, { id: { in: ids("CHAPELCO") } }] },
      select: chapelcoDaySelect
    }),
    prisma.chapelcoReservationDetails.findMany({
      where: { serviceDate: { gte: firstDay, lt: afterDay },
        reservation: { bookingMode: CHAPELCO_BOOKING_MODE, status: { in: [...chapelcoActiveReservationStatuses] },
          route: { bookingMode: CHAPELCO_BOOKING_MODE, specialType: "CHAPELCO" } } },
      select: { serviceDate: true, ascentSlot: true, reservation: { select: { routeId: true } } }
    })
  ]);
  const data: MapData = { from: +from, until: +until, movements: [], duties: [] };
  for (const schedule of schedules) addSchedule(data, schedule, canOpenRouteDetail);
  for (const trip of trips) addSpecialTrip(data, trip);
  addFlights(data, flights);
  addChapelco(data, chapelcoDays, chapelcoBookings);
  return data;
}
