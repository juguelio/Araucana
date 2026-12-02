import type { CalendarWeek } from "@/lib/admin/weekly-calendar";
import { prisma } from "@/lib/db/prisma";
import { dateOnly, statuses } from "@/lib/special-trips/data";
import { dayInterval } from "@/lib/special-trips/conflicts";
import { asignacionesDelDia } from "@/lib/special-trips/dia";
import { diaDelViaje, vigenteEn, whereSolapa } from "@/lib/special-trips/rango";
import { diasDeSemana, sumarDias } from "@/lib/school-runs/week";
import { specialTripsPath as base } from "../view";

export function readTripCalendarFilters(get: (key: string) => unknown) {
  const text = (key: string) => {
    const raw = get(key);
    return typeof raw === "string" ? raw.trim() : "";
  };
  const status = text("estado");
  return { q: text("q"), status: Object.hasOwn(statuses, status) ? status : "", vehicleId: text("nave") };
}

const time = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const detail = (count: number) => `${count} ${count === 1 ? "pasajero" : "pasajeros"}`;

type Filters = ReturnType<typeof readTripCalendarFilters>;

async function findCalendarTrips(start: string, end: string, { q, status, vehicleId }: Filters, withDrivers: boolean) {
  const weekStart = dayInterval(start).startsAt;
  const weekEnd = dayInterval(end).startsAt;
  return prisma.specialTrip.findMany({
    where: {
      AND: [
        whereSolapa(dateOnly(start)!, dateOnly(end)!),
        ...(status ? [{ status }] : []),
        ...(q ? [{ OR: [
          { client: { contains: q, mode: "insensitive" as const } },
          { destinationSearch: { contains: q, mode: "insensitive" as const } },
          { contactName: { contains: q, mode: "insensitive" as const } },
          { contactPhone: { contains: q } }, { contact: { contains: q, mode: "insensitive" as const } }
        ] }] : []),
        ...(vehicleId ? [{ assignments: { some: { vehicleId } } }] : [])
      ]
    },
    orderBy: [{ serviceDate: "asc" }, { client: "asc" }, { id: "asc" }],
    select: {
      id: true, client: true, destinationSearch: true, status: true, passengers: true, serviceDate: true, endDate: true,
      assignments: {
        where: {
          ...(vehicleId ? { vehicleId } : {}),
          startsAt: { lt: weekEnd }, endsAt: { gt: weekStart }
        },
        orderBy: { startsAt: "asc" },
        select: { startsAt: true, endsAt: true, vehicle: { select: { name: true } },
          driver: withDrivers && { select: { id: true, name: true, email: true } } }
      }
    }
  });
}

export function tripWeekQuery({ q, status, vehicleId }: Filters) {
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("estado", status);
  if (vehicleId) query.set("nave", vehicleId);
  return query;
}

export async function loadSpecialTripsWeek(start: string, filters: Filters): Promise<CalendarWeek> {
  return loadSpecialTripsCalendar(diasDeSemana(start), filters);
}

export async function loadSpecialTripsCalendar(dates: string[], filters: Filters): Promise<CalendarWeek> {
  const trips = await findCalendarTrips(dates[0], sumarDias(dates[dates.length - 1], 1), filters, false);
  const query = tripWeekQuery(filters);
  const suffix = query.size ? `&${query}` : "";
  const hrefDia = (date: string) => `${base}/dia?fecha=${date}${suffix}#listado-del-dia`;
  return {
    days: dates.map((date) => {
      const day = dateOnly(date)!;
      const { startsAt } = dayInterval(date);
      return {
        date,
        href: hrefDia(date),
        cards: trips.flatMap((trip) => {
          const dayOfTrip = diaDelViaje(trip, day);
          if (!dayOfTrip) return [];
          const assignments = asignacionesDelDia(trip.assignments, date);
          if (filters.vehicleId && !assignments.length) return [];
          const first = assignments[0];
          const hora = first && first.startsAt >= startsAt ? time.format(first.startsAt) : "";
          const progreso = dayOfTrip.total > 1 ? `Día ${dayOfTrip.numero} de ${dayOfTrip.total}` : "";
          return [{
            id: trip.id, href: hrefDia(date), title: trip.client,
            kicker: [progreso, hora].filter(Boolean).join(" · "),
            details: [
              trip.destinationSearch.trim().replace(/\s*\n\s*/g, " · "),
              assignments.length ? [...new Set(assignments.map(({ vehicle }) => vehicle.name))].join(", ") : "Sin nave asignada",
              trip.passengers === null ? "" : detail(trip.passengers)
            ].filter(Boolean),
            status: {
              label: statuses[trip.status as keyof typeof statuses] ?? trip.status,
              tone: trip.status === "CANCELLED" ? "cancelled" : trip.status === "PENDING" ? "warning" : trip.status === "CONFIRMED" ? "positive" : undefined
            }
          }];
        })
      };
    })
  };
}

type DriverTrip = { id: string; client: string; status: string; vehicles: Set<string>; start: Date | null; hora: string };

export async function loadSpecialTripsByDriver(dates: string[], filters: Filters) {
  const trips = await findCalendarTrips(dates[0], sumarDias(dates[dates.length - 1], 1), filters, true);
  const rows = new Map<string, { nombre: string; dias: Map<string, DriverTrip[]>; ids: Set<string> }>();
  for (const date of dates) {
    const day = dateOnly(date)!;
    const midnight = dayInterval(date).startsAt;
    for (const trip of trips) {
      if (!vigenteEn(trip, day)) continue;
      const assignments = asignacionesDelDia(trip.assignments, date);
      if (filters.vehicleId && !assignments.length) continue;
      const byDriver = new Map<string, DriverTrip>();
      for (const unit of assignments.length ? assignments : [null]) {
        const driver = unit?.driver;
        const key = driver?.id ?? "sin-chofer";
        let card = byDriver.get(key);
        if (!card) {
          const startTime = unit?.startsAt ?? null;
          card = {
            id: trip.id, client: trip.client, status: trip.status, vehicles: new Set(), start: startTime,
            hora: startTime && startTime >= midnight ? time.format(startTime) : ""
          };
          byDriver.set(key, card);
          let row = rows.get(key);
          if (!row) {
            row = { nombre: driver?.name?.trim() || driver?.email || "Sin chofer", dias: new Map(), ids: new Set() };
            rows.set(key, row);
          }
          row.ids.add(trip.id);
          if (!row.dias.has(date)) row.dias.set(date, []);
          row.dias.get(date)!.push(card);
        }
        if (unit) card.vehicles.add(unit.vehicle.name);
      }
    }
  }
  return Array.from(rows, ([clave, row]) => {
    for (const cards of row.dias.values()) {
      cards.sort((a, b) => (a.start?.getTime() ?? Infinity) - (b.start?.getTime() ?? Infinity) || a.client.localeCompare(b.client, "es"));
    }
    return { clave, nombre: row.nombre, dias: row.dias, total: row.ids.size };
  }).sort((a, b) => Number(a.clave !== "sin-chofer") - Number(b.clave !== "sin-chofer") || a.nombre.localeCompare(b.nombre, "es"));
}
