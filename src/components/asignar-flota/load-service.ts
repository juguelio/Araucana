"use server";

import { CHAPELCO_BOOKING_MODE, chapelcoActiveReservationStatuses } from "@/lib/chapelco/constants";
import { disponibilidadServicio } from "@/lib/school-runs/ocupacion";
import { prisma } from "@/lib/db/prisma";
import { getCurrentReservationsUserOrRedirect, getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { dayRange, localDateKey } from "@/lib/operations/day-board";
import { cargarOcupacionDelDia } from "@/lib/fleet/cargar-ocupacion";
import { opcionesParaAsignar } from "@/lib/fleet/opciones";
import { vueloParaSelector, INCLUDE_COMBIS_DEL_VUELO, opcionesDeCombi, vueloDeLaRecorrida } from "@/app/admin/aeropuerto/combi-modal";

import type { FleetKind } from "./service-crew-button";
import { dateOnly, ventanaDelRecorrido } from "@/lib/special-trips/data";
import { asignacionesDelDia } from "@/lib/special-trips/dia";
import { claveDe, vigenteEn } from "@/lib/special-trips/rango";

export async function loadServiceCrew(kind: FleetKind, id: string, returnTo: string, privateId?: string, day?: string) {
  if (kind === "AEROPUERTO") {
    await getCurrentReservationsUserOrRedirect();
    const flight = await prisma.flight.findUnique({ where: { id }, include: INCLUDE_COMBIS_DEL_VUELO });
    if (!flight) return { type: "error", message: "El vuelo ya no existe." } as const;
    const [options, occupations, peers] = await Promise.all([
      opcionesDeCombi(), cargarOcupacionDelDia(localDateKey(flight.scheduledAt)),
      flight.pickupGroupId ? prisma.flight.findMany({ where: { pickupGroupId: flight.pickupGroupId, id: { not: id } }, include: INCLUDE_COMBIS_DEL_VUELO }) : []
    ]);
    return { type: "airport" as const, props: { fieldsOnly: true, privateId, fleetReturn: returnTo, vuelo: vueloParaSelector(vueloDeLaRecorrida(flight, peers)), ...options,
      ocupacion: occupations, recorrida: peers.map(f => f.number), trigger: "", triggerLabel: "", triggerClassName: "", resetKey: "" } };
  }
  const include = { vehicle: { select: { id: true, name: true } }, driver: { select: { id: true, name: true, email: true } } };
  if (kind === "CONCESION") {
    await getCurrentAdminOrRedirect();
    const [run, options] = await Promise.all([
      prisma.schoolRun.findUnique({ where: { id }, include: { extraUnits: { orderBy: { id: "asc" } } } }), opcionesParaAsignar()
    ]);
    if (!run) return { type: "error", message: "El recorrido ya no existe." } as const;
    return { type: "school" as const, props: { title: run.routeName, ...options, ...await disponibilidadServicio(run), initial: [run, ...run.extraUnits].filter(u => u.vehicleId || u.driverId)
      .map(u => ({ vehicleId: u.vehicleId ?? "", driverId: u.driverId ?? "" })),
      fields: { id, returnTo, fecha: run.serviceDate.toISOString().slice(0, 10), revision: String(run.revision) } } };
  }
  if (kind === "ESPECIAL" || kind === "CHAPELCO") {
    await getCurrentReservationsUserOrRedirect();
    const trip = kind === "ESPECIAL" ? await prisma.specialTrip.findUnique({ where: { id }, include: { assignments: { include, orderBy: { startsAt: "asc" } } } }) : null;
    const serviceDate = day && dateOnly(day);
    // La primera asignación puede crear la jornada si ya hay reservas para esa fecha.
    const chapelco = kind === "CHAPELCO" && serviceDate ? await prisma.travelRoute.findFirst({
      where: { id, bookingMode: CHAPELCO_BOOKING_MODE, specialType: "CHAPELCO" },
      select: {
        chapelcoOperationDays: { where: { serviceDate }, include: { vehicleDuties: { where: { status: "ACTIVE" }, include } } },
        directReservations: { where: { bookingMode: CHAPELCO_BOOKING_MODE, status: { in: [...chapelcoActiveReservationStatuses] },
          chapelcoDetails: { serviceDate } }, take: 1, select: { id: true } }
      }
    }) : null;
    const operation = chapelco?.chapelcoOperationDays[0];
    const startDate = trip?.serviceDate ?? operation?.serviceDate ?? (chapelco?.directReservations.length ? serviceDate : null);
    if (!startDate) return { type: "error", message: "El servicio ya no está disponible." } as const;
    // Si otras jornadas ya tienen nave, «Sin nave asignada» abre el alta para la fecha que falta.
    // Para un viaje todavía sin asignaciones se propone todo el recorrido.
    const uncoveredDay = trip && day && serviceDate && vigenteEn(trip, serviceDate)
      && trip.assignments.length && !asignacionesDelDia(trip.assignments, day).length ? day : undefined;
    const departureDay = claveDe(startDate);
    const firstDay = uncoveredDay ?? departureDay;
    const lastDay = uncoveredDay ?? (trip?.endDate ? claveDe(trip.endDate) : firstDay);
    const [options, occupations] = await Promise.all([opcionesParaAsignar(), cargarOcupacionDelDia(firstDay, lastDay)]);
    const units = uncoveredDay ? [] : (trip?.assignments ?? operation?.vehicleDuties ?? []).map(u => ({ id: u.id, vehicle: { id: u.vehicle.id, label: u.vehicle.name },
      driver: u.driver && { id: u.driver.id, label: u.driver.name || u.driver.email } }));
    // La disponibilidad usa los horarios del recorrido. Si solo se cargó la hora de salida,
    // se propone en el día de partida y se deja la vuelta para que la complete el operador.
    const window = (uncoveredDay ? null : ventanaDelRecorrido(trip?.legs)) ?? {
      start: firstDay === departureDay && trip?.startMinutes != null
        ? +dayRange(firstDay).from + trip.startMinutes * 60_000 : null,
      end: null
    };
    return { type: "service" as const, props: { movement: { area: kind, title: trip?.client ?? "Jornada Chapelco", firstDay, lastDay, ...window },
      assignment: { serviceId: id, units }, options: { firstDay, lastDay, canEditRoutes: false, vehicles: kind === "CHAPELCO" ? options.naves.filter(v => v.seats > 0 && v.seats <= 80) : options.naves, drivers: options.choferes, occupations }, returnTo } };
  }
  await getCurrentAdminOrRedirect();
  const schedule = await prisma.schedule.findUnique({ where: { id }, include: {
    ...include, route: { select: { from: true, to: true } }, extraUnits: { include, orderBy: { createdAt: "asc" } }
  } });
  if (!schedule) return { type: "error", message: "La salida ya no existe." } as const;
  const firstDay = localDateKey(schedule.departureAt), lastDay = localDateKey(schedule.arrivalAt);
  const [options, occupations] = await Promise.all([opcionesParaAsignar(), cargarOcupacionDelDia(firstDay, lastDay)]);
  const units = [...(schedule.vehicle ? [{ ...schedule, vehicle: schedule.vehicle, extra: false }] : []),
    ...schedule.extraUnits.map(u => ({ ...u, extra: true }))].map(u => ({
      id: u.id, extra: u.extra, vehicle: { id: u.vehicle.id, label: u.vehicle.name },
      driver: u.driver && { id: u.driver.id, label: u.driver.name || u.driver.email }
    }));
  return { type: "service" as const, props: { movement: { area: "RUTA" as const, title: `${schedule.route.from} → ${schedule.route.to}`, firstDay, lastDay,
    start: +schedule.departureAt, end: +schedule.arrivalAt }, assignment: { serviceId: id, units },
    options: { firstDay, lastDay, vehicles: options.naves, drivers: options.choferes, occupations, canEditRoutes: true }, returnTo } };
}
