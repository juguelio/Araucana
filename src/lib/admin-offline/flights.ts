import type { Prisma } from "@prisma/client";
import { recordEntityAudit } from "@/lib/audit/entity";
import type { PublicUser } from "@/lib/auth/session";
import { detectFlightChange, jetSmartCanonicalNumber } from "@/lib/airport/flights";
import { PrivateVehicleGroupConflict, reagruparVuelos } from "@/lib/airport/pickup-group";
import { dayRange, localDateKey } from "@/lib/operations/day-board";
import { localDateTime, argentina } from "@/lib/special-trips/data";
import type { ValidatedOfflineOperation } from "./contracts";
import { OfflineReview } from "./review";

type Command = ValidatedOfflineOperation["command"];
type OfflineFlight = Extract<Command, { kind: "airport-flight-new" | "airport-flight-edit" | "airport-group" }>;

export async function saveOfflineFlight(tx: Prisma.TransactionClient, actor: PublicUser, command: OfflineFlight, id: string) {
  if (command.kind === "airport-flight-new") {
    const canonical = jetSmartCanonicalNumber(command.number);
    const number = canonical ?? command.number.toUpperCase();
    const scheduledAt = localDateTime(command.scheduledAt, argentina);
    if (!scheduledAt) throw new OfflineReview("Revisá el horario programado del vuelo.");
    const day = dayRange(localDateKey(scheduledAt));
    const sameFlight = await tx.flight.findFirst({ where: { number, direction: command.direction,
      scheduledAt: canonical ? { gte: day.from, lt: day.to } : scheduledAt } });
    if (sameFlight) throw new OfflineReview("Ese vuelo ya está cargado. Revisá la programación de Aeropuerto.");
    const saved = await tx.flight.create({ data: { id, number, airline: canonical ? "JA" : null, origin: command.origin,
      direction: command.direction, scheduledAt, notes: command.notes || null, source: "MANUAL", createdBy: actor.id } });
    await recordEntityAudit(tx, { actor, entity: "AIRPORT", entityId: saved.id, entityLabel: number,
      summary: "Vuelo cargado durante el corte.", after: saved });
    return { records: [{ id: saved.id }] };
  }
  if (command.kind === "airport-flight-edit") {
    const previous = await tx.flight.findUnique({ where: { id: command.flightId } });
    if (!previous || previous.updatedAt.toISOString() !== command.version) {
      throw new OfflineReview("El vuelo ya cambió en el servidor. Revisá el estado y horario vigentes.");
    }
    const estimatedAt = command.estimatedAt ? localDateTime(command.estimatedAt, argentina) : null;
    if (command.estimatedAt && !estimatedAt) throw new OfflineReview("Revisá la hora estimada.");
    const change = detectFlightChange(previous, { scheduledAt: previous.scheduledAt, estimatedAt, status: command.status });
    const updated = await tx.flight.update({ where: { id: previous.id }, data: {
      estimatedAt, status: command.status, notes: command.notes || null,
      actualAt: command.status === "LANDED" && previous.status !== "LANDED" ? new Date() : previous.actualAt,
      ...(change && { events: { create: change } })
    } });
    await recordEntityAudit(tx, { actor, entity: "AIRPORT", entityId: previous.id, entityLabel: previous.number,
      summary: "Estado del vuelo actualizado desde la oficina durante el corte.", before: previous, after: updated });
    return { records: [{ id: previous.id }] };
  }

  const selected = new Map(command.flights.map(item => [item.id, item.version]));
  const { from, to } = dayRange(command.day);
  const flights = await tx.flight.findMany({ where: { id: { in: [...selected.keys()] }, direction: command.direction,
    scheduledAt: { gte: from, lt: to }, status: { notIn: ["CANCELLED", "DIVERTED"] } } });
  if (flights.length !== selected.size || flights.some(flight => selected.get(flight.id) !== flight.updatedAt.toISOString())) {
    throw new OfflineReview("Un vuelo cambió desde que se preparó la recorrida.");
  }
  if (command.combine && command.direction === "ARRIVAL" && selected.size < 2) {
    throw new OfflineReview("Seleccioná al menos dos arribos para juntarlos.");
  }
  const ids = flights.map(flight => flight.id);
  if (command.direction === "DEPARTURE") {
    const start = command.combine && command.pickupAt ? localDateTime(command.pickupAt, argentina) : null;
    if (command.combine && (!start || +start < +from - 86400000 ||
        flights.some(flight => start >= flight.scheduledAt || (flight.estimatedAt && start >= flight.estimatedAt)))) {
      throw new OfflineReview("El inicio de la recorrida tiene que ser anterior a las partidas seleccionadas.");
    }
    await tx.flight.updateMany({ where: { id: { in: ids } }, data: { pickupStartOverrideAt: start } });
  }
  try {
    await reagruparVuelos(tx, ids, command.combine);
  } catch (error) {
    if (error instanceof PrivateVehicleGroupConflict) throw new OfflineReview(error.message);
    throw error;
  }
  await recordEntityAudit(tx, { actor, entity: "AIRPORT", entityId: ids[0], entityLabel: flights.map(item => item.number).join(" / "),
    summary: command.combine ? "Recorrida coordinada desde la copia local." : "Recorrida separada desde la copia local.",
    before: { pickupGroupId: flights.map(item => item.pickupGroupId).join(",") }, after: { flights: ids.join(",") } });
  return { message: "Recorrida actualizada." };
}
