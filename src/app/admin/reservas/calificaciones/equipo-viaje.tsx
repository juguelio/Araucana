import type { Prisma } from "@prisma/client";
import { argentinaDateKey, formatTravelDay, travelDayKey } from "@/lib/booking/admin-filters";
import { vehicleLabel } from "@/lib/booking/schedule-vehicle";
import { guardarEquipoExcursion } from "./actions";

export const driverFields = { id: true, name: true, email: true } as const;
export const vehicleFields = { id: true, name: true, internalNumber: true, licensePlate: true } as const;
const assigned = { driver: { select: driverFields }, vehicle: { select: vehicleFields } } as const;
export const rideFields = {
  id: true, boardingStop: true, dropoffStop: true, route: { select: { from: true, to: true } },
  seat: { select: { vehicleId: true } },
  schedule: { select: { ...assigned, departureAt: true, extraUnits: { select: assigned } } },
  airportDetails: { select: { direction: true, serviceDate: true, flightNumber: true,
    flight: { select: { scheduledAt: true } }, assignment: { select: assigned } } },
  chapelcoDetails: { select: { serviceDate: true, ascentSlot: true } },
  chapelcoStops: {
    where: { status: { not: "NO_SHOW" }, run: { status: { not: "CANCELLED" }, operationDay: { status: { not: "CANCELLED" } } } },
    select: { run: { select: { id: true, direction: true, sequence: true, vehicleDuty: { select: assigned } } } },
    orderBy: { run: { sequence: "asc" } }
  }
} satisfies Prisma.ReservationSelect;
type Ride = Prisma.ReservationGetPayload<{select: typeof rideFields}>;
export type Driver = Prisma.UserGetPayload<{select: typeof driverFields}>;
export type Vehicle = Prisma.VehicleGetPayload<{select: typeof vehicleFields}>;
type Unit = { driver: Driver | null; vehicle: Vehicle | null };
export type CrewLine = { source: string; driver: string | null; vehicle: string | null };

const hours = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hour12: false });
export const tripTime = (date: Date) => formatTravelDay(argentinaDateKey(date)) + " · " + hours.format(date);
export function crewLine(source: string, unit: Unit): CrewLine {
  return { source, driver: unit.driver && (unit.driver.name || unit.driver.email), vehicle: unit.vehicle && vehicleLabel(unit.vehicle) };
}

export function rideContext(ride: Ride, order: CrewLine[]) {
  const airport = ride.airportDetails;
  if (airport) return {
    title: (airport.direction === "ARRIVAL" ? "Desde el aeropuerto" : "Al aeropuerto") + " · " + airport.flightNumber,
    when: airport.flight ? tripTime(airport.flight.scheduledAt) + " (vuelo)" : formatTravelDay(argentinaDateKey(airport.serviceDate)),
    crew: order.length ? order : airport.assignment ? [crewLine("Asignación de la reserva", airport.assignment)] : []
  };
  const chapelco = ride.chapelcoDetails;
  if (chapelco) {
    const runs = new Map(ride.chapelcoStops.map(({ run }) => [run.id, run]));
    return { title: "Cerro Chapelco", when: formatTravelDay(travelDayKey(chapelco.serviceDate, null)) + " · Ascenso " + chapelco.ascentSlot,
      crew: [...runs.values()].sort((a,b) => Number(b.direction === "UP") - Number(a.direction === "UP") || a.sequence - b.sequence)
        .map(run => crewLine(run.direction === "UP" ? "Subida" : "Bajada", run.vehicleDuty)) };
  }
  const from = ride.boardingStop || ride.route?.from;
  const to = ride.dropoffStop || ride.route?.to;
  const schedule = ride.schedule;
  const title = [from, to].filter(Boolean).join(" → ") || "Traslado";
  const when = schedule ? tripTime(schedule.departureAt) : "Fecha del viaje sin registrar";
  if (!schedule) return { title, when, crew: [] };
  const units = [schedule, ...schedule.extraUnits];
  const chosen = ride.seat ? units.find(unit => unit.vehicle?.id === ride.seat?.vehicleId) : units.length === 1 ? schedule : null;
  const crew = chosen ? [crewLine(units.length > 1 ? "Unidad del asiento registrado" : "Asignación de la salida", chosen)] : [];
  return { title, when, crew, missing: units.length > 1 ? "Salida con varias unidades · sin identificar para esta reserva" : undefined };
}

export function Equipo({ lines, missing }: { lines: CrewLine[]; missing?: string }) {
  if (!lines.length) return <div className="sv-crew"><small>{missing ?? "Chofer y camioneta sin registrar"}</small></div>;
  return <div className="sv-crew">{lines.map((line, i) => <div key={i}><small>{line.source}</small>
    <span><b>Chofer</b> {line.driver ?? "Sin registrar"}</span>
    <span><b>Camioneta</b> {line.vehicle ?? "Sin registrar"}</span></div>)}</div>;
}

export function EditarEquipo({ bookingId, unit, drivers, vehicles, view, attended, page, buscar }: {
  bookingId: string; unit: Unit; drivers: Driver[]; vehicles: Vehicle[]; view: string; attended: boolean; page: number; buscar: string;
}) {
  return <details className="sv-edit-crew"><summary>{unit.driver || unit.vehicle ? "Corregir equipo" : "Registrar equipo"}</summary>
    <form action={guardarEquipoExcursion}>
      <input type="hidden" name="reserva" value={bookingId} />
      <input type="hidden" name="choferAnterior" value={unit.driver?.id ?? ""} />
      <input type="hidden" name="naveAnterior" value={unit.vehicle?.id ?? ""} />
      <input type="hidden" name="vista" value={view} /><input type="hidden" name="atendidas" value={attended ? "1" : ""} />
      <input type="hidden" name="buscar" value={buscar} />
      <input type="hidden" name="pagina" value={page} />
      <label>Chofer de la reserva<select name="chofer" defaultValue={unit.driver?.id ?? ""}><option value="">Sin registrar</option>
        {drivers.map(d => <option key={d.id} value={d.id}>{d.name || d.email}</option>)}</select></label>
      <label>Camioneta de la reserva<select name="nave" defaultValue={unit.vehicle?.id ?? ""}><option value="">Sin registrar</option>
        {vehicles.map(v => <option key={v.id} value={v.id}>{vehicleLabel(v)}</option>)}</select></label>
      <button className="ghost-button">Guardar equipo</button>
    </form></details>;
}
