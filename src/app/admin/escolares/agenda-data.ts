import type { Prisma } from "@prisma/client";
import { cargarOcupacionDelDia } from "@/lib/fleet/cargar-ocupacion";
import type { Ocupacion } from "@/lib/fleet/ocupacion";
import { tituloDeNave } from "@/lib/fleet/titulo-de-nave";
import { prisma } from "@/lib/db/prisma";
import { schoolUnitDetails } from "@/lib/school-runs/crew";
import { choquesDelDia, estadoDelServicio, leerTurno, type Choque } from "@/lib/school-runs/dia";
import { normalizarNombre } from "@/lib/school-runs/import-key";
import { crucesExternos, unidadesDelDia } from "@/lib/school-runs/ocupacion";
import { fechaUTC } from "@/lib/school-runs/week";
import type { SchoolFilters } from "./view";

const fields = {
  id: true, serviceDate: true, routeName: true, shift: true, kind: true, companion: true, notes: true, review: true,
  driverId: true, vehicleId: true, extraUnits: schoolUnitDetails,
  driver: { select: { name: true, email: true } }, vehicle: { select: { name: true, internalNumber: true } }
} as const;
type Run = Prisma.SchoolRunGetPayload<{ select: typeof fields }>;
type Unit = Pick<Run, "driverId" | "driver" | "vehicleId" | "vehicle">;
export const driverName = (unit: Unit) => unit.driver?.name?.trim() || unit.driver?.email || "Sin chofer";
export const vehicleName = (unit: Unit) => unit.vehicle ? tituloDeNave(unit.vehicle) : "Sin nave";
const dateKey = (date: Date) => date.toISOString().slice(0, 10);

function matches(run: Run, search: string) {
  return !search || normalizarNombre([run.routeName, run.companion, run.shift, leerTurno(run.shift).etiqueta,
    ...[run, ...run.extraUnits].flatMap(u => [driverName(u), vehicleName(u), u.vehicle?.internalNumber])
  ].join(" ")).includes(search);
}

function rowsForDay(date: string, all: Run[], visible: Run[], operations: Ocupacion[]) {
  // Se cruzan todos los tipos del día antes de filtrar. Los avisos de una unidad extra enlazan a su servicio.
  const conflicts = choquesDelDia(unidadesDelDia(all));
  const owner = new Map(all.flatMap(run => run.extraUnits.map(unit => [unit.id, run.id] as const)));
  const occupied = new Map<string, ReturnType<typeof crucesExternos>>();
  return visible.map(run => {
    const turno = leerTurno(run.shift);
    const external = occupied.get(turno.clave) ?? crucesExternos(date, run.shift, operations);
    occupied.set(turno.clave, external);
    const units = [run, ...run.extraUnits];
    const warnings = units.flatMap(unit => {
      const list: Choque[] = [...(conflicts.get(unit.id) ?? [])];
      const driver = unit.driverId && external.choferes[unit.driverId];
      const vehicle = unit.vehicleId && external.naves[unit.vehicleId];
      if (driver) list.push({ recurso: "chofer", seguro: driver.estado === "ocupada", conId: "", detalle: driver.detalle });
      if (vehicle) list.push({ recurso: "nave", seguro: vehicle.estado === "ocupada", conId: "", detalle: vehicle.detalle });
      return list.map(item => ({
        ...item, conId: owner.get(item.conId) ?? item.conId,
        label: item.recurso === "nave" ? vehicleName(unit) : driverName(unit)
      }));
    });
    const estado = estadoDelServicio(units.some(u => !u.driverId) ? { ...run, driverId: null } : run, warnings);
    return { run, date, turno, units, warnings, estado };
  }).sort((a, b) => a.turno.orden - b.turno.orden || a.run.routeName.localeCompare(b.run.routeName, "es", { numeric: true }));
}

export type Service = ReturnType<typeof rowsForDay>[number];
export type ServiceDays = Map<string, Service[]>;

/** El detalle cruza el turno con la jornada completa, sin recortar las naves por chofer. */
export async function loadSchoolEvent(id: string) {
  const run = await prisma.schoolRun.findUnique({ where: { id }, select: { ...fields, source: true } });
  if (!run) return null;
  const date = dateKey(run.serviceDate);
  const [others, operations] = await Promise.all([
    prisma.schoolRun.findMany({ where: { serviceDate: run.serviceDate, id: { not: id } }, select: fields }),
    cargarOcupacionDelDia(date).catch(() => [])
  ]);
  const [service] = rowsForDay(date, [run, ...others], [run], operations);
  return { ...service, source: run.source };
}

// Una revisión o un choque también pueden acompañar a un servicio pendiente de asignación.
export function matchesStatus(row: Service, status: SchoolFilters["filtro"]) {
  return status === "todos" || row.estado === status || (status === "choque" && row.warnings.some(c => c.seguro))
    || (status === "revisar" && !!row.run.review?.trim());
}

export function groupByDriver(days: ServiceDays) {
  const drivers = new Map<string, { clave: string; nombre: string; total: number; dias: ServiceDays }>();
  for (const [date, services] of days) {
    for (const service of services) {
      const byDriver = new Map<string, Service["units"]>();
      for (const unit of service.units) {
        const id = unit.driverId || "sin-chofer";
        if (!byDriver.has(id)) byDriver.set(id, []);
        byDriver.get(id)!.push(unit);
      }
      for (const [clave, units] of byDriver) {
        const group = drivers.get(clave) ?? { clave, nombre: driverName(units[0]), total: 0, dias: new Map<string, Service[]>() };
        if (!group.dias.has(date)) group.dias.set(date, []);
        group.dias.get(date)!.push({ ...service, units });
        group.total++;
        drivers.set(clave, group);
      }
    }
  }
  return [...drivers.values()].sort((a, b) => Number(a.clave !== "sin-chofer") - Number(b.clave !== "sin-chofer") || a.nombre.localeCompare(b.nombre, "es"));
}

// Cada página conserva jornadas enteras, incluso si una sola tiene más de 50 servicios.
export function paginateDays(counts: { date: string; count: number }[], page: number) {
  const pages: { dates: string[]; size: number; offset: number }[] = [];
  let total = 0;
  for (const { date, count } of counts) {
    if (!count) continue;
    const last = pages.at(-1);
    if (!last || last.size + count > 50) pages.push({ dates: [date], size: count, offset: total });
    else { last.dates.push(date); last.size += count; }
    total += count;
  }
  const totalPages = pages.length || 1;
  const selected = pages[Math.min(page, totalPages) - 1] ?? { dates: [], size: 0, offset: 0 };
  return { ...selected, total, totalPages };
}

export async function loadSchoolAgenda(filters: SchoolFilters, today: string, month?: { gte: Date; lt: Date }) {
  const { tipo, fecha, filtro, pagina, vista } = filters;
  const search = normalizarNombre(filters.q);
  const start = fechaUTC(today)!;
  const day = fecha ? fechaUTC(fecha) : null;
  const period = { todos: undefined, pasados: { lt: start }, hoy: start, proximos: { gte: start } }[vista];
  const order = month || vista === "proximos" ? "asc" : "desc";
  const plain = !month && !day && !search && (filtro === "todos" || filtro === "falta");
  // La entrada habitual solo busca las fechas y cantidades del historial. Se cargan los detalles de la página visible.
  const counts = plain ? await prisma.schoolRun.groupBy({
    by: ["serviceDate"], orderBy: { serviceDate: order }, _count: { _all: true },
    where: { serviceDate: period, ...(tipo && { kind: tipo }), ...(filtro === "falta" && {
      OR: [{ vehicleId: null }, { driverId: null }, { extraUnits: { some: { driverId: null } } }]
    }) }
  }) : [];
  const paging = plain ? paginateDays(counts.map(group => ({ date: dateKey(group.serviceDate), count: group._count._all })), pagina) : null;
  const range = month ?? day ?? (paging ? { in: paging.dates.map(date => new Date(date)) } : period);
  const runs = await prisma.schoolRun.findMany({
    where: range ? { serviceDate: range } : {},
    select: fields, orderBy: [{ serviceDate: order }, { id: "asc" }]
  });
  const all = new Map<string, Run[]>();
  const selected = new Map<string, Run[]>();
  for (const run of runs) {
    const date = dateKey(run.serviceDate);
    if (!all.has(date)) all.set(date, []);
    all.get(date)!.push(run);
    if ((tipo && run.kind !== tipo) || !matches(run, search)) continue;
    if (!selected.has(date)) selected.set(date, []);
    selected.get(date)!.push(run);
  }
  const pagination = paging ?? (!month && filtro === "todos"
    ? paginateDays([...selected].map(([date, rows]) => ({ date, count: rows.length })), pagina) : null);
  const dates = pagination?.dates ?? [...selected.keys()];
  const days: ServiceDays = new Map();
  // Se limita cada consulta de ocupación a un mes, aun cuando se busque en el historial.
  const operations = new Map<string, Ocupacion[]>();
  for (const date of dates) {
    const visible = selected.get(date) ?? [];
    if (!visible.length) continue;
    const key = date.slice(0, 7);
    if (!operations.has(key)) {
      const sameMonth = dates.filter(d => d.startsWith(key)).sort();
      const occupied = await cargarOcupacionDelDia(sameMonth[0], sameMonth[sameMonth.length - 1]).catch(() => []);
      operations.set(key, occupied);
    }
    const rows = rowsForDay(date, all.get(date)!, visible, operations.get(key)!).filter(row => matchesStatus(row, filtro));
    if (rows.length) days.set(date, rows);
  }
  const result = pagination ?? paginateDays([...days].map(([date, rows]) => ({ date, count: rows.length })), pagina);
  if (!month && !pagination) for (const date of days.keys()) if (!result.dates.includes(date)) days.delete(date);
  return { days, ...result };
}
