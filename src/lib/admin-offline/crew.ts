import type { Prisma } from "@prisma/client";
import { recordEntityAudit } from "@/lib/audit/entity";
import type { AuditActor, AuditEntity } from "@/lib/audit/record";
import { addScheduleUnit, primaryVehicleProblem } from "@/lib/booking/schedule-unit-service";
import { saveAirportFleet } from "@/lib/airport/fleet-assignment";
import { vuelosDeLaRecorrida } from "@/lib/airport/pickup-group";
import { butacasParaAeropuerto } from "@/lib/airport/capacity";
import { airportServiceWindow } from "@/lib/airport/service-window";
import { dayInterval, driverConflicts, fleetConflicts, lockFleet } from "@/lib/special-trips/conflicts";
import type { ValidatedOfflineOperation } from "./contracts";
import { OfflineReview } from "./review";

type Actor = AuditActor & { id: string };
type CrewCommand = Extract<ValidatedOfflineOperation["command"], { kind: "crew" }>;
type CrewFields = { vehicleId: string | null; driverId: string | null };

export function crewVersion(row: CrewFields, revision?: Date) {
  return [row.vehicleId ?? "", row.driverId ?? "", revision?.toISOString() ?? ""].join(":");
}

async function validateCrew(tx: Prisma.TransactionClient, vehicleId: string, driverId: string | null) {
  await lockFleet(tx, [vehicleId]);
  const [vehicle, driver] = await Promise.all([
    tx.vehicle.findFirst({ where: { id: vehicleId, isActive: true, kind: { not: "UTILITARIO" } },
      select: { _count: { select: { seats: true } } } }),
    driverId ? tx.user.findFirst({ where: { id: driverId, role: "DRIVER", isActive: true }, select: { id: true } }) : null
  ]);
  if (!vehicle) throw new OfflineReview("La nave ya no está disponible. Elegí una unidad activa.");
  if (driverId && !driver) throw new OfflineReview("El chofer ya no está disponible.");
  return vehicle._count.seats;
}

function checkVersion(expected: string, row: CrewFields, revision?: Date) {
  if (expected !== crewVersion(row, revision)) {
    throw new OfflineReview("Otra persona cambió la asignación. Compará los cambios con la salida actual.");
  }
}

function checkConflicts(conflicts: { label: string }[]) {
  if (conflicts.length) {
    throw new OfflineReview(`Revisá el cruce de flota con ${conflicts[0].label}.`);
  }
}

export async function addOfflineAirportVehicle(tx: Prisma.TransactionClient, actor: Actor,
  command: Extract<ValidatedOfflineOperation["command"], { kind: "airport-add-vehicle" }>) {
  const flight = await tx.flight.findUnique({ where: { id: command.flightId } });
  if (!flight || command.version !== flight.updatedAt.toISOString() || ["CANCELLED", "DIVERTED"].includes(flight.status)) {
    throw new OfflineReview("El vuelo cambió. Actualizá la recorrida antes de sumar una nave.");
  }
  await validateCrew(tx, command.vehicleId, command.driverId);
  if (!command.privateReservationId) {
    const members = await vuelosDeLaRecorrida(tx, flight);
    const ids = new Set(members.map(item => item.id));
    checkConflicts((await fleetConflicts(tx, { vehicleId: command.vehicleId, ...airportServiceWindow(flight) }))
      .filter(item => ![...ids].some(id => item.href.endsWith(`#vuelo-${id}`))));
  }
  const result = await saveAirportFleet(tx, actor, { ...command, confirmation: "" });
  if ("error" in result) throw new OfflineReview(result.error);
  if ("conflicts" in result) checkConflicts(result.conflicts);
}

export async function addOfflineRegularVehicle(tx: Prisma.TransactionClient, actor: Actor,
  command: Extract<ValidatedOfflineOperation["command"], { kind: "regular-add-vehicle" }>) {
  const { scheduleId, vehicleId, driverId } = command;
  const schedule = await tx.schedule.findUnique({ where: { id: scheduleId } });
  if (!schedule || schedule.updatedAt.toISOString() !== command.version || schedule.status !== "OPEN") {
    throw new OfflineReview("La salida cambió. Revisá la flota antes de sumar una nave.");
  }
  await validateCrew(tx, vehicleId, driverId);
  if (driverId) checkConflicts(await driverConflicts(tx, {
    driverId, startsAt: schedule.departureAt, endsAt: schedule.arrivalAt
  }));
  const result = await addScheduleUnit({ actor, scheduleId, vehicleId, driverId, confirmation: "" }, tx);
  if ("error" in result) throw new OfflineReview(result.error);
  if ("conflicts" in result) checkConflicts(result.conflicts);
  await tx.schedule.update({ where: { id: scheduleId }, data: { updatedAt: new Date() } });
}

export async function saveOfflineCrew(tx: Prisma.TransactionClient, actor: Actor, command: CrewCommand) {
  const { target, targetId, version, vehicleId, driverId } = command;
  const data = { vehicleId, driverId };
  const seats = await validateCrew(tx, vehicleId, driverId);
  const audit = async (entity: AuditEntity, entityId: string, before: CrewFields) =>
    recordEntityAudit(tx, { actor, entity, entityId, summary: "Asignación registrada desde el panel sin conexión.", before, after: data });

  if (target === "airport") {
    const current = await tx.airportVehicleAssignment.findUnique({ where: { id: targetId }, include: { flight: true } });
    if (!current || ["CANCELLED", "DIVERTED"].includes(current.flight.status)) throw new OfflineReview("La asignación del vuelo ya no está activa.");
    checkVersion(version, current, current.updatedAt);
    if (current.vehicleId === vehicleId && current.driverId === driverId) return;
    const request = {
      flightId: current.flightId, vehicleId, driverId, confirmation: "",
      ...(current.privateReservationId && { privateReservationId: current.privateReservationId,
        assignmentId: current.id, previousDriverId: current.driverId ?? "", previousVehicleId: current.vehicleId })
    };
    const replacing = !current.privateReservationId && vehicleId !== current.vehicleId;
    const members = replacing ? await vuelosDeLaRecorrida(tx, current.flight) : [];
    if (replacing) {
      const memberIds = members.map(flight => flight.id);
      const old = await tx.vehicle.findUniqueOrThrow({ where: { id: current.vehicleId }, select: { _count: { select: { seats: true } } } });
      if (butacasParaAeropuerto(seats) < butacasParaAeropuerto(old._count.seats)) {
        throw new OfflineReview("La nave de reemplazo tiene menos plazas. Revisá el reparto desde Aeropuerto.");
      }
      if (await tx.airportVehicleAssignment.count({ where: { flightId: { in: memberIds }, vehicleId } })) {
        throw new OfflineReview("La nave ya está en la recorrida.");
      }
      const window = airportServiceWindow(current.flight);
      checkConflicts(await fleetConflicts(tx, { vehicleId, ...window }));
      // El chofer que pasa a la nave nueva deja de estar en la anterior. Si falla cualquier
      // validación posterior se revierte la operación, incluso el retiro de la nave original.
      await tx.airportVehicleAssignment.deleteMany({
        where: { flightId: { in: memberIds }, vehicleId: current.vehicleId, privateReservationId: null }
      });
    }
    const result = await saveAirportFleet(tx, actor, request);
    if ("error" in result) throw new OfflineReview(result.error);
    if ("conflicts" in result) checkConflicts(result.conflicts);
    return;
  }

  if (target === "special") {
    const current = await tx.specialTripAssignment.findUnique({ where: { id: targetId }, include: { trip: true } });
    if (!current || current.trip.status === "CANCELLED") throw new OfflineReview("La asignación del viaje ya no está activa.");
    checkVersion(version, current, current.trip.updatedAt);
    const { startsAt, endsAt } = current;
    if (current.vehicleId !== vehicleId) {
      const sibling = await tx.specialTripAssignment.count({ where: { tripId: current.tripId, id: { not: current.id },
        vehicleId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
      if (sibling) throw new OfflineReview("La nave ya está asignada para ese tramo.");
      checkConflicts(await fleetConflicts(tx, { vehicleId, startsAt, endsAt }, current.tripId));
    }
    if (driverId && driverId !== current.driverId) {
      checkConflicts(await driverConflicts(tx, { driverId, startsAt, endsAt }));
    }
    await tx.specialTripAssignment.update({ where: { id: targetId }, data });
    await tx.specialTrip.update({ where: { id: current.tripId }, data: { updatedAt: new Date() } });
    await audit("SPECIAL_TRIP", current.tripId, current);
    return;
  }

  if (target === "chapelco") {
    const current = await tx.chapelcoVehicleDuty.findUnique({ where: { id: targetId }, include: { operationDay: true } });
    if (!current || current.status !== "ACTIVE" || current.operationDay.status === "CANCELLED") {
      throw new OfflineReview("La guardia de Chapelco ya no está activa.");
    }
    checkVersion(version, current, current.updatedAt);
    const interval = dayInterval(current.operationDay.serviceDate.toISOString().slice(0, 10));
    if (current.vehicleId !== vehicleId) {
      if (seats < current.capacity) throw new OfflineReview("La nave de reemplazo tiene menos plazas que el turno.");
      checkConflicts(await fleetConflicts(tx, { vehicleId, ...interval }));
    }
    if (driverId && driverId !== current.driverId) checkConflicts(await driverConflicts(tx, { driverId, ...interval }));
    await tx.chapelcoVehicleDuty.update({ where: { id: targetId }, data });
    await audit("CHAPELCO", current.operationDayId, current);
    return;
  }

  const unit = target === "regular-unit" ? await tx.scheduleUnit.findUnique({ where: { id: targetId } }) : null;
  if (target === "regular-unit" && !unit) throw new OfflineReview("La nave ya no está en la salida.");
  const schedule = await tx.schedule.findUnique({ where: { id: unit?.scheduleId ?? targetId }, include: {
    vehicle: { select: { isActive: true, _count: { select: { seats: true } } } },
    extraUnits: { include: { vehicle: { select: { isActive: true, _count: { select: { seats: true } } } } } },
    reservations: { where: { status: { not: "CANCELLED" } }, select: { passengerCount: true } }
  } });
  if (!schedule || ["CANCELLED", "CANCELED", "CLOSED", "INACTIVE"].includes(schedule.status)) {
    throw new OfflineReview("La salida ya no está abierta.");
  }
  const current = unit ?? schedule;
  checkVersion(version, current, schedule.updatedAt);
  const { departureAt: startsAt, arrivalAt: endsAt } = schedule;
  if (current.vehicleId !== vehicleId) {
    checkConflicts(await fleetConflicts(tx, { vehicleId, startsAt, endsAt }, undefined, schedule.id));
    if (!unit) {
      const problem = await primaryVehicleProblem(tx, schedule.id, vehicleId);
      if (problem) throw new OfflineReview(problem);
    } else {
      const other = schedule.extraUnits.filter(item => item.id !== unit.id);
      if (schedule.vehicleId === vehicleId || other.some(item => item.vehicleId === vehicleId)) {
        throw new OfflineReview("La nave ya está asignada a esta salida.");
      }
      const capacity = (schedule.vehicle?.isActive ? schedule.vehicle._count.seats : 0) + seats +
        other.reduce((count, item) => count + (item.vehicle.isActive ? item.vehicle._count.seats : 0), 0);
      if (schedule.reservations.reduce((count, item) => count + item.passengerCount, 0) > capacity) {
        throw new OfflineReview("La nueva asignación no cubre a todos los pasajeros.");
      }
    }
  }
  if (driverId && driverId !== current.driverId) checkConflicts(await driverConflicts(tx, { driverId, startsAt, endsAt }));
  if (unit) {
    await tx.scheduleUnit.update({ where: { id: targetId }, data });
    await tx.schedule.update({ where: { id: schedule.id }, data: { updatedAt: new Date() } });
  } else {
    await tx.schedule.update({ where: { id: targetId }, data });
  }
  await audit("SCHEDULE", schedule.id, current);
}
