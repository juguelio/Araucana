import type { CalendarCard, CalendarWeek } from "@/lib/admin/weekly-calendar";
import { prisma } from "@/lib/db/prisma";
import { dateOnly, horaDeMinutos, statuses } from "@/lib/special-trips/data";
import { dayInterval } from "@/lib/special-trips/conflicts";
import { asignacionesDelDia } from "@/lib/special-trips/dia";
import { itineraryByDate, planForDay, readLegs } from "@/lib/special-trips/daily-plan";
import { diaDelViaje, esDeVariosDias, vigenteEn, whereSolapa } from "@/lib/special-trips/rango";
import { diasDeSemana, sumarDias } from "@/lib/school-runs/week";
import { specialTripsPath as base } from "../view";
import { ordenarChoferes, unidadesPorChofer } from "../por-chofer";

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
const canAssign = (status: string) => status === "PENDING" || status === "CONFIRMED";

export function tripCard(trip: {
  id: string; reservationCode?: string | null; client: string; status: string; updatedAt: Date; cancellationReason: string | null;
  destinationSearch: string; passengers: number | null;
}, vehicles: string[], startTime: string, departure?: Date) {
  return {
    id: trip.id, reservationCode: trip.reservationCode, title: trip.client, statusKey: trip.status, updatedAt: trip.updatedAt, cancellationReason: trip.cancellationReason,
    hour: startTime || (departure ? time.format(departure) : ""),
    destination: trip.destinationSearch.trim().replace(/\s*\n\s*/g, " · "),
    vehicles: [...new Set(vehicles)],
    needsVehicle: !trip.reservationCode && !vehicles.length && canAssign(trip.status),
    passengers: trip.passengers === null ? "" : detail(trip.passengers),
    status: {
      label: statuses[trip.status as keyof typeof statuses] ?? trip.status,
      tone: trip.status === "CANCELLED" ? "cancelled" : trip.status === "PENDING" ? "warning" : trip.status === "CONFIRMED" ? "positive" : undefined
    } satisfies CalendarCard["status"]
  };
}

type Filters = ReturnType<typeof readTripCalendarFilters>;

async function findCalendarTrips(start: string, end: string, { q, status, vehicleId }: Filters, withDrivers: boolean) {
  const weekStart = dayInterval(start).startsAt;
  const weekEnd = dayInterval(end).startsAt;
  const trips = await prisma.specialAgenda.findMany({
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
      id: true, reservationCode: true, client: true, destinationSearch: true, status: true, passengers: true, serviceDate: true, endDate: true, startMinutes: true,
      updatedAt: true, cancellationReason: true, legs: true,
      assignments: {
        where: {
          ...(vehicleId ? { vehicleId } : {}),
          startsAt: { lt: weekEnd }, endsAt: { gt: weekStart }
        },
        orderBy: { startsAt: "asc" },
        select: { startsAt: true, endsAt: true, vehicleId: true, vehicle: { select: { name: true, internalNumber: true } },
          driver: withDrivers && { select: { id: true, name: true, email: true } },
          coDriver: withDrivers && { select: { id: true, name: true, email: true } } }
      }
    }
  });
  return trips.map(trip => ({
    ...trip, itinerary: esDeVariosDias(trip) ? itineraryByDate(trip, readLegs(trip.legs)) : undefined
  }));
}

export function tripWeekQuery({ q, status, vehicleId }: Filters) {
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("estado", status);
  if (vehicleId) query.set("nave", vehicleId);
  return query;
}

export async function loadSpecialTripsWeek(start: string, filters: Filters): Promise<CalendarWeek> {
  const { days } = await loadSpecialTripsCalendar(diasDeSemana(start), filters);
  // El endpoint de calendario conserva los siete días y el formato de las tarjetas compartidas.
  return { days: days.map(({ date, href, cards }) => ({
    date, href,
    cards: cards.map(({ id, reservationCode, title, progress, hour, destination, vehicles, passengers, status }) => ({
      id, href: reservationCode ? `/admin/reservas/${reservationCode}` : href, title, status,
      kicker: [progress, hour].filter(Boolean).join(" · "),
      details: [destination, vehicles.join(", ") || "Sin nave asignada", passengers].filter(Boolean)
    }))
  })) };
}

export async function loadSpecialTripsCalendar(dates: string[], filters: Filters) {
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
          const first = assignments.find(assignment => assignment.startsAt >= startsAt);
          const route = trip.itinerary?.get(date);
          const startTime = (dayOfTrip.primero && horaDeMinutos(trip.startMinutes)) || route?.departure || "";
          return [{
            ...tripCard(trip, assignments.map(({ vehicle }) => vehicle.name), startTime, first?.startsAt),
            plan: trip.itinerary && planForDay(route, assignments, true),
            step: trip.itinerary && `Día ${dayOfTrip.numero}/${dayOfTrip.total}`,
            stage: dayOfTrip.total === 1 || trip.status === "CANCELLED" ? "" :
              dayOfTrip.primero ? "Sale" : dayOfTrip.ultimo ? "Vuelve" : "En viaje",
            progress: dayOfTrip.total > 1 ? `Día ${dayOfTrip.numero} de ${dayOfTrip.total}` : ""
          }];
        })
      };
    })
  };
}

type DriverTrip = {
  id: string; reservationCode?: string | null; client: string; status: string; updatedAt: Date; cancellationReason: string | null;
  vehicles: Set<string>; needsVehicle: boolean; start: Date | null; hora: string;
  plan?: ReturnType<typeof planForDay>;
};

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
      const route = trip.itinerary?.get(date);
      for (const { clave, nombre, items } of unidadesPorChofer(assignments).values()) {
        let row = rows.get(clave);
        if (!row) {
          row = { nombre, dias: new Map(), ids: new Set() };
          rows.set(clave, row);
        }
        const start = items[0]?.startsAt ?? null;
        const scheduled = !start && +trip.serviceDate === +day ? horaDeMinutos(trip.startMinutes) : "";
        row.ids.add(trip.id);
        if (!row.dias.has(date)) row.dias.set(date, []);
        row.dias.get(date)!.push({
          id: trip.id, reservationCode: trip.reservationCode, client: trip.client, status: trip.status, vehicles: new Set(items.map(unit => unit.vehicle.name)), start,
          updatedAt: trip.updatedAt, cancellationReason: trip.cancellationReason,
          plan: trip.itinerary && planForDay(route, items, true),
          needsVehicle: !trip.reservationCode && !items.length && canAssign(trip.status),
          hora: scheduled || route?.departure || (start && start >= midnight ? time.format(start) : "")
        });
      }
    }
  }
  return Array.from(rows, ([clave, row]) => {
    for (const cards of row.dias.values()) {
      cards.sort((a, b) => (a.hora || "24:00").localeCompare(b.hora || "24:00") || a.client.localeCompare(b.client, "es"));
    }
    return { clave, nombre: row.nombre, dias: row.dias, total: row.ids.size };
  }).sort(ordenarChoferes);
}
