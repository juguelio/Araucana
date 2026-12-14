"use server";

import { createScheduleCrew } from "@/lib/booking/create-schedule-crew";
import { readCrew } from "@/lib/fleet/crew-input";
import { revalidatePath } from "next/cache";
import { getCurrentOfficeUserOrRedirect, getCurrentAdminOrRedirect, getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { recordScheduleAudit } from "@/lib/audit/schedule";
import { recordEntityAuditAfterCommit } from "@/lib/audit/entity";
import { camposHorarioDeVuelo, horaEfectivaDelVuelo } from "@/lib/airport/effective-time";
import { flightLabel } from "@/lib/airport/fleet-assignment";
import { vehicleConflictNotice } from "@/lib/booking/schedule-vehicle";
import { ultimoDia } from "@/lib/special-trips/rango";
import { conflictKey, fleetConflicts, lockFleet, recordAcceptance, type FleetConflict } from "@/lib/special-trips/conflicts";
import type { Prisma } from "@prisma/client";
import { isDateKey, localDateKey } from "@/lib/operations/day-board";
import { redirectToBoard } from "./return-to";
import { addScheduleUnit, primaryVehicleProblem, removeScheduleUnit, updateScheduleUnit, type UnitResult } from "@/lib/booking/schedule-unit-service";

export type CrewState = { error?: string; conflicts?: FleetConflict[]; confirmation?: string };

function value(formData: FormData, key: string) {
  const entry = formData.get(key);
  return typeof entry === "string" ? entry.trim() : "";
}

function personLabel(person: { name: string | null; email: string } | null | undefined) {
  return person ? person.name ?? person.email : null;
}

/** Sólo se asignan choferes: usuarios activos con rol de chofer (los de /admin/choferes). */
async function activeDriver(driverId: string) {
  return prisma.user.findFirst({ where: { id: driverId, role: "DRIVER", isActive: true }, select: { id: true, name: true, email: true } });
}

/**
 * En el tablero, un choque seguro (otra salida o un viaje especial en ese horario) no se guarda; un
 * posible cruce (aeropuerto y Chapelco, que se cuentan por día completo porque no se sabe cuánto dura
 * el traslado) se muestra y se guarda si se confirma. Antes, la combi del vuelo de las 08:30 no se
 * podía usar en ninguna salida de ruta en todo el día.
 */
function checkConflicts(conflicts: FleetConflict[], proposal: unknown, confirmationSent: string): CrewState | null {
  if (conflicts.some((conflict) => !conflict.possible)) return { error: "hard" };
  const confirmation = conflictKey(conflicts, proposal);
  if (conflicts.length && confirmationSent !== confirmation) return { conflicts, confirmation };
  return null;
}

function boardDate(formData: FormData, fallback: Date) {
  const date = value(formData, "date");
  return isDateKey(date) ? date : localDateKey(fallback);
}

/** El día del tablero desde el que se editó un viaje especial; si no vino, el día en que sale (un DATE a las 00:00Z). */
function tripBoardDate(formData: FormData, serviceDate: Date) {
  const date = value(formData, "date");
  return isDateKey(date) ? date : serviceDate.toISOString().slice(0, 10);
}

/**
 * Nave y chofer de una salida de ruta, en un solo paso (issue #174). La nave se valida igual que el
 * cambio rápido del calendario (#81): unidad activa y sin otro servicio en ese horario. El chofer es
 * nuevo: antes las salidas de ruta no tenían.
 */
export async function saveScheduleCrewAction(_state: CrewState, formData: FormData): Promise<CrewState> {
  const actor = await getCurrentOfficeUserOrRedirect();
  const id = value(formData, "id");
  const vehicleId = value(formData, "vehicleId");
  const driverId = value(formData, "driverId") || null;
  if (value(formData, "kind") === "EXTRA") {
    if (!vehicleId) return { error: "Elegí la nave." };
    const result = await updateScheduleUnit({ actor, unitId: id, vehicleId, driverId, confirmation: value(formData, "confirmation") });
    return afterUnitChange(result, formData);
  }

  const current = id
    ? await prisma.schedule.findUnique({
      where: { id },
      select: { id: true, routeId: true, vehicleId: true, driverId: true, departureAt: true, arrivalAt: true, status: true, route: { select: { slug: true } } }
    })
    : null;
  if (!current) return { error: "La salida ya no existe." };
  const dateKey = boardDate(formData, current.departureAt);
  if (!vehicleId) return { error: "Elegí la nave de la salida." };

  const vehicleChanged = vehicleId !== current.vehicleId;
  const driverChanged = driverId !== current.driverId;
  if (!vehicleChanged && !driverChanged) redirectToBoard(dateKey, "La salida ya tenía esa nave y ese chofer.", formData);

  if (driverId && driverChanged && !(await activeDriver(driverId))) {
    return { error: "Ese chofer no está disponible: elegí un chofer activo." };
  }
  if (vehicleChanged) {
    const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { isActive: true } });
    if (!vehicle?.isActive) return { error: "Esa nave no está disponible: elegí una unidad activa." };
  }

  const result = await prisma.$transaction(async (tx) => {
    let conflicts: FleetConflict[] = [];
    if (vehicleChanged) {
      await lockFleet(tx, [vehicleId]);
      conflicts = await fleetConflicts(tx, { vehicleId, startsAt: current.departureAt, endsAt: current.arrivalAt }, undefined, current.id);
      const check = checkConflicts(conflicts, [current.id, vehicleId], value(formData, "confirmation"));
      if (check) return check.error ? { error: vehicleConflictNotice(conflicts.filter((c) => !c.possible)) } : check;
      const problem = await primaryVehicleProblem(tx, current.id, vehicleId);
      if (problem) return { error: problem };
    }
    const before = await tx.schedule.findUnique({ where: { id: current.id } });
    const updated = await tx.schedule.update({ where: { id: current.id }, data: { vehicleId, driverId } });
    await recordAcceptance(tx, "PUBLIC", current.id, actor.id, conflicts);
    const summary = vehicleChanged && driverChanged
      ? "Nave y chofer de la salida cambiados."
      : vehicleChanged ? "Nave de la salida cambiada." : driverId ? "Chofer de la salida asignado." : "Chofer de la salida quitado.";
    await recordScheduleAudit(tx, actor, summary, before, updated);
    return { summary };
  });
  if (!("summary" in result)) return result;

  revalidatePath("/admin/salidas-del-dia");
  revalidatePath(`/admin/rutas/${current.routeId}/salidas`);
  revalidatePath(`/admin/rutas/${current.routeId}/salidas/${current.id}`);
  if (vehicleChanged && current.route.slug) {
    revalidatePath(`/rutas/${current.route.slug}`);
    revalidatePath(`/reservar/${current.route.slug}`);
  }
  redirectToBoard(dateKey, vehicleChanged ? "Salida actualizada." : driverId ? "Chofer asignado a la salida." : "Chofer quitado de la salida.", formData);
}

/** Chofer de una combi ya asignada a un vuelo. Agregar o quitar la combi sigue en las acciones del aeropuerto. */
export async function setAirportDriverAction(formData: FormData) {
  const actor = await getCurrentReservationsUserOrRedirect();
  const id = value(formData, "id");
  const driverId = value(formData, "driverId") || null;
  const assignment = await prisma.airportVehicleAssignment.findUnique({
    where: { id },
    select: { driverId: true, flight: { select: { id: true, number: true, ...camposHorarioDeVuelo } }, vehicle: { select: { name: true } }, driver: { select: { name: true, email: true } } }
  });
  const fallbackDate = boardDate(formData, new Date());
  if (!assignment) redirectToBoard(fallbackDate, "Esa combi ya no está asignada al vuelo.");
  const dateKey = boardDate(formData, horaEfectivaDelVuelo(assignment.flight));
  if (assignment.driverId === driverId) redirectToBoard(dateKey, "La combi ya tenía ese chofer.");
  const driver = driverId ? await activeDriver(driverId) : null;
  if (driverId && !driver) redirectToBoard(dateKey, "Ese chofer no está disponible: elegí un chofer activo.");

  await prisma.airportVehicleAssignment.update({ where: { id }, data: { driverId } });
  await recordEntityAuditAfterCommit(prisma, {
    actor, entity: "AIRPORT", entityId: assignment.flight.id,
    entityLabel: flightLabel(assignment.flight),
    action: "UPDATE",
    summary: `Chofer de la combi ${assignment.vehicle.name} cambiado en el vuelo.`,
    before: { driver: personLabel(assignment.driver) },
    after: { driver: personLabel(driver) }
  });
  revalidatePath("/admin/aeropuerto");
  revalidatePath("/admin/salidas-del-dia");
  redirectToBoard(dateKey, driverId ? "Chofer asignado a la combi." : "Chofer quitado de la combi.");
}

/** Chofer de una nave del día de Chapelco. Agregar o quitar la nave sigue en las acciones de Chapelco. */
export async function setChapelcoDriverAction(formData: FormData) {
  const actor = await getCurrentReservationsUserOrRedirect();
  const id = value(formData, "id");
  const driverId = value(formData, "driverId") || null;
  const duty = await prisma.chapelcoVehicleDuty.findUnique({
    where: { id },
    select: { driverId: true, operationDayId: true, operationDay: { select: { serviceDate: true } }, vehicle: { select: { name: true } }, driver: { select: { name: true, email: true } } }
  });
  const fallbackDate = boardDate(formData, new Date());
  if (!duty) redirectToBoard(fallbackDate, "Esa nave ya no está en la operación de Chapelco.", formData);
  const day = duty.operationDay.serviceDate.toISOString().slice(0, 10);
  if (duty.driverId === driverId) redirectToBoard(day, "La nave ya tenía ese chofer.", formData);
  const driver = driverId ? await activeDriver(driverId) : null;
  if (driverId && !driver) redirectToBoard(day, "Ese chofer no está disponible: elegí un chofer activo.", formData);

  await prisma.chapelcoVehicleDuty.update({ where: { id }, data: { driverId } });
  await recordEntityAuditAfterCommit(prisma, {
    actor, entity: "CHAPELCO", entityId: duty.operationDayId, entityLabel: `Operación del ${day}`,
    action: "UPDATE",
    summary: `Chofer de la nave ${duty.vehicle.name} cambiado en la operación de Chapelco.`,
    before: { driver: personLabel(duty.driver) },
    after: { driver: personLabel(driver) }
  });
  revalidatePath("/admin/chapelco");
  revalidatePath("/admin/salidas-del-dia");
  redirectToBoard(day, driverId ? "Chofer asignado a la nave." : "Chofer quitado de la nave.", formData);
}

// ── Más flexibilidad desde el tablero (pedido de Jugue, 16-nov): crear salidas, sumar unidades y
//    asignar naves y choferes de los viajes especiales sin salir de «Salidas del día». ──────────────

export type BoardFormState = { error?: string; conflicts?: FleetConflict[]; confirmation?: string };

function timeOnDay(dateKey: string, hhmm: string) {
  if (!isDateKey(dateKey) || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const date = new Date(`${dateKey}T${hhmm}:00-03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Salida nueva de una ruta para el día del tablero, con nave y chofer. También es «sumar otra
 * unidad»: en el sistema cada unidad de una ruta es su propia salida (con sus asientos a la venta),
 * así que dos combis a las 08:00 son dos salidas a las 08:00. La llegada sale de la duración de la
 * ruta. La nave se controla contra todo lo que ya tiene ese horario, igual que el calendario.
 */
export async function createBoardScheduleAction(_state: BoardFormState, formData: FormData): Promise<BoardFormState> {
  const actor = await getCurrentAdminOrRedirect();
  const dateKey = value(formData, "date");
  const routeId = value(formData, "routeId");
  const vehicleId = value(formData, "vehicleId") || null;
  const driverId = value(formData, "driverId") || null;
  const departureAt = timeOnDay(dateKey, value(formData, "time"));
  if (!routeId) return { error: "Elegí la ruta." };
  if (!departureAt) return { error: "Poné la hora de salida." };
  if (driverId && !vehicleId) return { error: "Elegí la nave para asignar ese chofer." };

  const [route, vehicle] = await Promise.all([
    prisma.travelRoute.findUnique({ where: { id: routeId }, select: { id: true, slug: true, durationMin: true, bookingMode: true, isActive: true } }),
    vehicleId ? prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { isActive: true } }) : null
  ]);
  if (!route || ["AIRPORT", "CHAPELCO"].includes(route.bookingMode)) return { error: "Esa ruta no tiene salidas propias: elegí otra." };
  if (vehicleId && !vehicle?.isActive) return { error: "Esa nave no está disponible: elegí una unidad activa." };
  if (driverId && !(await activeDriver(driverId))) return { error: "Ese chofer no está disponible: elegí un chofer activo." };
  const arrivalAt = new Date(departureAt.getTime() + Math.max(route.durationMin, 1) * 60000);

  // Si la ruta ya tiene una salida a esa hora, la nave se suma a esa salida en vez de crear otra:
  // una salida puede llevar varias naves y el cupo es la suma de todas.
  const existing = await prisma.schedule.findFirst({
    where: { routeId, departureAt, status: { notIn: ["CLOSED", "CANCELLED"] } },
    orderBy: { createdAt: "asc" },
    select: { id: true }
  });
  const input = readCrew(formData);
  if (input?.error) return { error: input.error };
  if (input?.crew) {
    const saved = await createScheduleCrew(actor, { routeId, departureAt, arrivalAt, status: "OPEN" }, input.crew, value(formData, "confirmation"), existing?.id, true);
    if (!saved.id) return saved;
    return afterUnitChange({ ok: true, schedule: { id: saved.id, routeId, departureAt, slug: route.slug }, summary: existing ? "Naves sumadas a la salida." : "Salida creada." }, formData);
  }
  if (existing) {
    if (!vehicleId) return { error: "Ya hay una salida de esa ruta a esa hora." };
    const added = await addScheduleUnit({ actor, scheduleId: existing.id, vehicleId, driverId, confirmation: value(formData, "confirmation") });
    return afterUnitChange(added, formData);
  }

  const result = await prisma.$transaction(async (tx) => {
    if (vehicleId) await lockFleet(tx, [vehicleId]);
    const conflicts = vehicleId ? await fleetConflicts(tx, { vehicleId, startsAt: departureAt, endsAt: arrivalAt }) : [];
    const check = checkConflicts(conflicts, [routeId, vehicleId, departureAt.toISOString()], value(formData, "confirmation"));
    if (check?.error) {
      const labels = [...new Set(conflicts.filter((c) => !c.possible).map((c) => c.label))];
      return { error: `No se creó la salida: la nave ya está tomada en ese horario (${labels.join("; ")}).` };
    }
    if (check) return check;
    const created = await tx.schedule.create({ data: { routeId, vehicleId, driverId, departureAt, arrivalAt, status: "OPEN" } });
    await recordAcceptance(tx, "PUBLIC", created.id, actor.id, conflicts);
    await recordScheduleAudit(tx, actor, "Salida creada desde Salidas del día.", null, created);
    return { id: created.id };
  });
  if (!("id" in result)) return result;

  revalidatePath("/admin/salidas-del-dia");
  revalidatePath("/admin/choferes");
  revalidatePath("/admin/servicio-publico");
  revalidatePath(`/admin/rutas/${routeId}/salidas`);
  revalidatePath(`/rutas/${route.slug}`);
  revalidatePath(`/reservar/${route.slug}`);
  redirectToBoard(dateKey, route.isActive ? "Salida creada." : "Salida creada. Ojo: la ruta está inactiva y no se vende en la web.");
}

/**
 * Lo que queda después de sumar, cambiar o quitar una nave de una salida: el aviso del choque o del
 * error, o volver al tablero con las pantallas de la salida y de la venta refrescadas (el cupo cambió).
 */
function afterUnitChange(result: UnitResult, formData: FormData): CrewState {
  if (!result.ok) return result;
  const { schedule, summary } = result;
  revalidatePath("/admin/salidas-del-dia");
  revalidatePath(`/admin/rutas/${schedule.routeId}/salidas`);
  revalidatePath(`/admin/rutas/${schedule.routeId}/salidas/${schedule.id}`);
  if (schedule.slug) {
    revalidatePath(`/rutas/${schedule.slug}`);
    revalidatePath(`/reservar/${schedule.slug}`);
  }
  redirectToBoard(boardDate(formData, schedule.departureAt), summary, formData);
}

/** Sumar otra nave (con su chofer) a una salida: el cupo pasa a ser la suma de los asientos. */
export async function addBoardUnitAction(_state: BoardFormState, formData: FormData): Promise<BoardFormState> {
  const actor = await getCurrentOfficeUserOrRedirect();
  const vehicleId = value(formData, "vehicleId");
  if (!vehicleId) return { error: "Elegí la nave." };
  const result = await addScheduleUnit({
    actor, scheduleId: value(formData, "scheduleId"), vehicleId,
    driverId: value(formData, "driverId") || null, confirmation: value(formData, "confirmation")
  });
  return afterUnitChange(result, formData);
}

/**
 * Quitar una nave de una salida. Si la salida tiene otras naves, se saca sólo esa (con la principal,
 * la siguiente pasa a su lugar), siempre que con las que quedan entren los pasajeros. Si es la única
 * nave, se borra la salida, y eso sólo si no tiene reservas (si tiene, se cierra desde la salida).
 */
export async function removeBoardScheduleAction(formData: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const id = value(formData, "id");
  if (value(formData, "kind") === "EXTRA") {
    const result = await removeScheduleUnit({ actor, unitId: id });
    if (!result.ok) redirectToBoard(boardDate(formData, new Date()), "error" in result ? result.error : "No se pudo quitar la nave.");
    afterUnitChange(result, formData);
    return;
  }
  if (await prisma.scheduleUnit.count({ where: { scheduleId: id } })) {
    const result = await removeScheduleUnit({ actor, primaryOf: id });
    if (!result.ok) redirectToBoard(boardDate(formData, new Date()), "error" in result ? result.error : "No se pudo quitar la nave.");
    afterUnitChange(result, formData);
    return;
  }
  const schedule = await prisma.schedule.findUnique({ where: { id }, select: { id: true, routeId: true, departureAt: true, route: { select: { slug: true } }, _count: { select: { reservations: true } } } });
  const fallback = boardDate(formData, new Date());
  if (!schedule) redirectToBoard(fallback, "Esa salida ya no existe.");
  const dateKey = boardDate(formData, schedule.departureAt);
  if (schedule._count.reservations > 0) redirectToBoard(dateKey, "Esa salida tiene reservas: no se quita desde acá. Cerrala o pasá las reservas desde la salida.");
  await prisma.$transaction(async (tx) => {
    const before = await tx.schedule.findUnique({ where: { id } });
    await recordScheduleAudit(tx, actor, "Salida quitada desde Salidas del día.", before, null);
    await tx.schedule.delete({ where: { id } });
  });
  revalidatePath("/admin/salidas-del-dia");
  revalidatePath(`/admin/rutas/${schedule.routeId}/salidas`);
  revalidatePath(`/rutas/${schedule.route.slug}`);
  redirectToBoard(dateKey, "Unidad quitada.");
}

/**
 * La ficha del viaje especial guarda con control de versión (`updatedAt`). Cuando el tablero toca sus
 * naves, se actualiza también el viaje: si alguien tiene la ficha abierta, al guardar le avisa que el
 * viaje cambió en vez de pisar lo que se hizo acá.
 */
async function touchTrip(tx: Prisma.TransactionClient, tripId: string) {
  await tx.specialTrip.update({ where: { id: tripId }, data: { updatedAt: new Date() } });
}

async function auditTrip(actor: Awaited<ReturnType<typeof getCurrentReservationsUserOrRedirect>>, tripId: string, client: string, summary: string, before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  await recordEntityAuditAfterCommit(prisma, { actor, entity: "SPECIAL_TRIP", entityId: tripId, entityLabel: client.slice(0, 120), action: "UPDATE", summary, before, after });
}

/** Chofer de una nave de un viaje especial. */
export async function setSpecialDriverAction(formData: FormData) {
  const actor = await getCurrentReservationsUserOrRedirect();
  const id = value(formData, "id");
  const driverId = value(formData, "driverId") || null;
  const assignment = await prisma.specialTripAssignment.findUnique({
    where: { id },
    select: { driverId: true, tripId: true, vehicle: { select: { name: true } }, driver: { select: { name: true, email: true } }, trip: { select: { client: true, serviceDate: true } } }
  });
  const fallback = boardDate(formData, new Date());
  if (!assignment) redirectToBoard(fallback, "Esa nave ya no está en el viaje.", formData);
  // Se vuelve al día que se estaba mirando: un viaje de varios días se edita desde cualquiera de sus días.
  const dateKey = tripBoardDate(formData, assignment.trip.serviceDate);
  if (assignment.driverId === driverId) redirectToBoard(dateKey, "La nave ya tenía ese chofer.", formData);
  const driver = driverId ? await activeDriver(driverId) : null;
  if (driverId && !driver) redirectToBoard(dateKey, "Ese chofer no está disponible: elegí un chofer activo.", formData);
  await prisma.$transaction(async (tx) => {
    await tx.specialTripAssignment.update({ where: { id }, data: { driverId } });
    await touchTrip(tx, assignment.tripId);
  });
  await auditTrip(actor, assignment.tripId, assignment.trip.client, `Chofer de la nave ${assignment.vehicle.name} cambiado en el viaje.`, { driver: personLabel(assignment.driver) }, { driver: personLabel(driver) });
  revalidatePath("/admin/salidas-del-dia");
  revalidatePath(`/admin/viajes-especiales/${assignment.tripId}`);
  redirectToBoard(dateKey, driverId ? "Chofer asignado al viaje." : "Chofer quitado del viaje.", formData);
}

/**
 * Sumar una nave a un viaje especial, con su horario (por defecto el de la primera nave del viaje).
 * Los choques se muestran y piden confirmación, igual que en la ficha del viaje.
 */
export async function addSpecialVehicleAction(_state: BoardFormState, formData: FormData): Promise<BoardFormState> {
  const actor = await getCurrentReservationsUserOrRedirect();
  const tripId = value(formData, "tripId");
  const vehicleId = value(formData, "vehicleId");
  const driverId = value(formData, "driverId") || null;
  const trip = await prisma.specialTrip.findUnique({ where: { id: tripId }, select: { id: true, client: true, serviceDate: true, endDate: true, status: true } });
  if (!trip) return { error: "El viaje ya no existe." };
  const dateKey = tripBoardDate(formData, trip.serviceDate);
  // El mapa asigna por tramo. El listado usa las fechas del viaje completo.
  const startDay = value(formData, "startDay") || trip.serviceDate.toISOString().slice(0, 10);
  const startsAt = timeOnDay(startDay, value(formData, "from"));
  const endDay = value(formData, "endDay") || ultimoDia(trip).toISOString().slice(0, 10);
  const endsAt = timeOnDay(endDay, value(formData, "to"));
  if (!vehicleId) return { error: "Elegí la nave." };
  if (!startsAt || !endsAt || endsAt <= startsAt) return { error: "Revisá el horario: «hasta» tiene que ser después de «desde»." };
  const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { name: true, isActive: true } });
  if (!vehicle?.isActive) return { error: "Esa nave no está disponible: elegí una unidad activa." };
  const driver = driverId ? await activeDriver(driverId) : null;
  if (driverId && !driver) return { error: "Ese chofer no está disponible: elegí un chofer activo." };

  const result = await prisma.$transaction(async (tx) => {
    await lockFleet(tx, [vehicleId]);
    if (await tx.specialTripAssignment.findFirst({ where: { tripId, vehicleId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } })) {
      return { error: "Esa nave ya tiene un turno en el viaje en ese horario." };
    }
    const found = trip.status === "CANCELLED" ? [] : await fleetConflicts(tx, { vehicleId, startsAt, endsAt }, trip.id);
    const conflicts = [...new Map(found.map((c) => [c.id, c])).values()];
    const confirmation = conflictKey(conflicts, [trip.id, vehicleId, startsAt.toISOString(), endsAt.toISOString()]);
    if (conflicts.length && value(formData, "confirmation") !== confirmation) return { conflicts, confirmation };
    await tx.specialTripAssignment.create({ data: { tripId: trip.id, vehicleId, driverId, startsAt, endsAt } });
    await recordAcceptance(tx, "SPECIAL", trip.id, actor.id, conflicts);
    await touchTrip(tx, trip.id);
    return { saved: true };
  });
  if (!("saved" in result)) return result;
  await auditTrip(actor, trip.id, trip.client, `Nave ${vehicle.name} sumada al viaje.`, null, { vehicle: vehicle.name, driver: personLabel(driver), from: value(formData, "from"), to: value(formData, "to") });
  revalidatePath("/admin/salidas-del-dia");
  revalidatePath(`/admin/viajes-especiales/${trip.id}`);
  redirectToBoard(dateKey, "Nave sumada al viaje.", formData);
}

/** Quitar una nave de un viaje especial. */
export async function removeSpecialVehicleAction(formData: FormData) {
  const actor = await getCurrentReservationsUserOrRedirect();
  const id = value(formData, "id");
  const assignment = await prisma.specialTripAssignment.findUnique({
    where: { id },
    select: { tripId: true, vehicle: { select: { name: true } }, driver: { select: { name: true, email: true } }, trip: { select: { client: true, serviceDate: true } } }
  });
  const fallback = boardDate(formData, new Date());
  if (!assignment) redirectToBoard(fallback, "Esa nave ya no está en el viaje.");
  const dateKey = tripBoardDate(formData, assignment.trip.serviceDate);
  await prisma.$transaction(async (tx) => {
    await tx.specialTripAssignment.delete({ where: { id } });
    await touchTrip(tx, assignment.tripId);
  });
  await auditTrip(actor, assignment.tripId, assignment.trip.client, `Nave ${assignment.vehicle.name} quitada del viaje.`, { vehicle: assignment.vehicle.name, driver: personLabel(assignment.driver) }, null);
  revalidatePath("/admin/salidas-del-dia");
  revalidatePath(`/admin/viajes-especiales/${assignment.tripId}`);
  redirectToBoard(dateKey, "Nave quitada del viaje.");
}
