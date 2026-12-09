import type { Prisma } from "@prisma/client";
import { groupAgendaByDriver, paginateDays } from "@/lib/admin/service-agenda";
import { adminScheduleWhere, argentinaDayStart, normalizarBusqueda } from "@/lib/booking/admin-filters";
import { listAdminSchedules } from "@/lib/booking/repository";
import { prisma } from "@/lib/db/prisma";
import { salidasDeTerminal, terminalDe, type SalidaDeTerminal } from "@/lib/public-service/board";
import { type PublicFilters } from "./view";

const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Salta" });
export function departureUnits(row: SalidaDeTerminal) {
  return [
    { vehicleId: row.vehicleId, vehicleName: row.nave, driverId: row.driverId, driverName: row.driverName },
    ...(row.extraCrew ?? [])
  ];
}

export type Departure = SalidaDeTerminal & { units: ReturnType<typeof departureUnits> };
export type DepartureDays = Map<string, Departure[]>;

export function groupByDriver(days: DepartureDays) {
  return groupAgendaByDriver(days, unit => unit.driverName || "Sin chofer");
}

export function assignmentLabel(row: Departure) {
  return row.units.some(u => !u.vehicleId) ? "Sin nave asignada" :
    row.units.some(u => !u.driverId) ? "Sin chofer asignado" : null;
}

function period(filters: PublicFilters, today: string, month?: string[]): Prisma.ScheduleWhereInput {
  if (month) return adminScheduleWhere({ date: month[0], until: month.at(-1) });
  if (filters.fecha || filters.vista === "hoy") return adminScheduleWhere({ date: filters.fecha ?? today });
  if (filters.vista === "todos") return {};
  const start = argentinaDayStart(today);
  return { departureAt: filters.vista === "pasados" ? { lt: start } : { gte: start } };
}

async function routesAndSearch({ terminal, q }: PublicFilters): Promise<Prisma.ScheduleWhereInput> {
  const term = normalizarBusqueda(q);
  const [routes, vehicles, drivers] = await Promise.all([
    prisma.travelRoute.findMany({
      where: { isActive: true, bookingMode: "SEATED" }, select: { id: true, from: true, to: true }
    }),
    term ? prisma.vehicle.findMany({ select: { id: true, name: true, licensePlate: true, internalNumber: true } }) : [],
    term ? prisma.user.findMany({ where: { role: "DRIVER" }, select: { id: true, name: true, email: true } }) : []
  ]);
  const eligible = routes.filter(r => terminal ? terminalDe(r.from) === terminal : !!terminalDe(r.from));
  const routeId = { in: eligible.map(r => r.id) };
  if (!term) return { routeId };
  const matches = (...values: (string | null)[]) => normalizarBusqueda(values.join(" ")).includes(term);
  const vehicleId = { in: vehicles.filter(v => matches(v.name, v.licensePlate, v.internalNumber)).map(v => v.id) };
  const driverId = { in: drivers.filter(d => matches(d.name, d.email)).map(d => d.id) };
  return { routeId, OR: [
    { routeId: { in: eligible.filter(r => matches(r.from, r.to)).map(r => r.id) } },
    { vehicleId }, { driverId }, { extraUnits: { some: { OR: [{ vehicleId }, { driverId }] } } }
  ] };
}

export async function loadPublicAgenda(filters: PublicFilters, today: string, month?: string[]) {
  const { estado, vista, pagina } = filters;
  const status: Prisma.ScheduleWhereInput = estado === "sin-asignar"
    ? { OR: [{ vehicleId: null }, { driverId: null }, { extraUnits: { some: { driverId: null } } }] }
    : estado ? { status: estado } : {};
  // El historial sólo carga identificadores y fechas. Cupos, reservas y naves se consultan para la página visible.
  const candidates = await prisma.schedule.findMany({
    where: { AND: [await routesAndSearch(filters), period(filters, today, month), status] },
    select: { id: true, departureAt: true },
    orderBy: { departureAt: !month && vista === "pasados" ? "desc" : "asc" }
  });
  const idsByDay = new Map<string, string[]>();
  for (const candidate of candidates) {
    const date = localDay.format(candidate.departureAt);
    if (!idsByDay.has(date)) idsByDay.set(date, []);
    idsByDay.get(date)!.push(candidate.id);
  }
  const paging = paginateDays([...idsByDay].map(([date, ids]) => ({ date, count: ids.length })), pagina,
    !month && vista === "todos" ? today : undefined);
  const dates = month ? [...idsByDay.keys()] : paging.dates;
  const scheduleIds = dates.flatMap(date => idsByDay.get(date)!);
  const rows = scheduleIds.length ? await listAdminSchedules({ scheduleIds, activeRoutesOnly: true }) : [];
  const days: DepartureDays = new Map(dates.map(date => [date, []]));
  for (const row of salidasDeTerminal(rows)) {
    days.get(localDay.format(row.salidaAt))?.push({ ...row, units: departureUnits(row) });
  }
  for (const [date, items] of days) if (!items.length) days.delete(date);
  return { ...paging, days };
}
