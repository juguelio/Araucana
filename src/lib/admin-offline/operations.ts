import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { createAccountingEntry } from "@/lib/accounting/service";
import { assertMesAbierto } from "@/lib/accounting/cierre";
import { saveOfflineAirportReservation } from "@/lib/airport/booking";
import { butacasParaAeropuerto } from "@/lib/airport/capacity";
import { vuelosDeLaRecorrida } from "@/lib/airport/pickup-group";
import { getAirportCoverage } from "@/lib/airport/pickup-zone-settings";
import { airportPickupZoneOf } from "@/lib/airport/pickup-zone";
import { recordEntityAudit } from "@/lib/audit/entity";
import { recordAudit } from "@/lib/audit/record";
import { isAdminRole } from "@/lib/auth/roles";
import type { PublicUser } from "@/lib/auth/session";
import { fullPaymentAmounts } from "@/lib/payments/currency";
import { canRegisterManualPayment } from "@/lib/booking/admin-price";
import { saveOfflineRouteReservation } from "@/lib/booking/repository";
import { pagosDelViaje } from "@/lib/clients/clientes-corporativos";
import { prisma } from "@/lib/db/prisma";
import { dateOnly, localDateTime, MAX_TRIP_PAYMENTS, MAX_TRIP_POINTS, parseMoney, topeDeCobro } from "@/lib/special-trips/data";
import { addOfflineRegularVehicle, addOfflineAirportVehicle, saveOfflineCrew } from "./crew";
import type { OfflineResult, ValidatedOfflineOperation } from "./contracts";
import { OfflineReview } from "./review";
import { saveOfflineFlight } from "./flights";

export function canSendOfflineOperation(user: PublicUser, command: ValidatedOfflineOperation["command"]) {
  if (command.kind === "expense" || command.kind === "regular-add-vehicle") return isAdminRole(user.role);
  if (command.kind === "crew" && (command.target === "regular" || command.target === "regular-unit")) return isAdminRole(user.role);
  return true;
}

function centsAsAmount(cents: number) {
  return (cents / 100).toFixed(2);
}

async function ensureOpenPeriod(tx: Prisma.TransactionClient, date: Date) {
  try {
    await assertMesAbierto(date, tx);
  } catch (error) {
    if (error instanceof Error && error.message.includes("cerr")) throw new OfflineReview(error.message);
    throw error;
  }
}

async function resultOf(tx: Prisma.TransactionClient, actor: PublicUser, id: string, leg = 0) {
  const receipt = await tx.adminOfflineOperation.findFirst({ where: { id, actorId: actor.id } });
  const record = (receipt?.result as OfflineResult | undefined)?.records?.[leg];
  if (!record) throw new OfflineReview("Primero tiene que sincronizarse la reserva o el viaje asociado.");
  return record.id;
}

async function apply(tx: Prisma.TransactionClient, actor: PublicUser, operation: ValidatedOfflineOperation): Promise<OfflineResult> {
  const { command } = operation;
  const confirmedAt = new Date(operation.occurredAt);

  switch (command.kind) {
    case "airport": {
      if (new Set(command.legs.map(leg => leg.flightId)).size !== command.legs.length) {
        throw new OfflineReview("Elegí un vuelo distinto para cada tramo.");
      }
      const records = await saveOfflineAirportReservation(tx, { ...command, confirmedAt, creator: actor });
      return { records };
    }
    case "reservation": {
      const schedule = await tx.schedule.findUnique({ where: { id: command.scheduleId }, include: { route: true } });
      if (!schedule || schedule.route.bookingMode !== "SEATED") {
        throw new OfflineReview("No se encontró la salida de Servicio Público.");
      }
      if (schedule.route.currency !== command.currency) throw new OfflineReview("Cambió la moneda de la salida. Revisá el importe acordado.");
      const code = await saveOfflineRouteReservation(tx, {
        ...command, pasajero: { data: command.passenger }, overrideTotalCents: command.totalCents, creator: actor, offlineConfirmedAt: confirmedAt
      });
      const saved = await tx.reservation.findUniqueOrThrow({ where: { code }, select: { id: true, code: true, shortCode: true } });
      return { records: [{ ...saved, ...((schedule.departureAt <= new Date() || schedule.status !== "OPEN") &&
        { review: "La salida cambió o ya comenzó. Revisá el servicio que se confirmó." }) }] };
    }
    case "special": {
      const serviceDate = dateOnly(command.serviceDate);
      const endDate = command.endDate ? dateOnly(command.endDate) : null;
      if (!serviceDate || (command.endDate && (!endDate || endDate < serviceDate))) {
        throw new OfflineReview("Revisá las fechas del viaje especial.");
      }
      if (!command.legs[0].departure.startsWith(`${command.serviceDate}T`)) throw new OfflineReview("Revisá la fecha de salida del primer tramo.");
      for (const leg of command.legs) {
        const from = localDateTime(leg.departure, leg.zone);
        const to = leg.arrival ? localDateTime(leg.arrival, leg.arrivalZone ?? leg.zone) : null;
        if (!from || (leg.arrival && (!to || to <= from)) || (!leg.description && (!leg.origin || !leg.destination)) ||
            (leg.points?.length ?? 0) > MAX_TRIP_POINTS) {
          throw new OfflineReview("Revisá los lugares y los horarios de los tramos.");
        }
      }
      const legs = command.legs as Prisma.InputJsonValue;
      const saved = await tx.specialTrip.create({ data: {
        serviceDate, endDate, client: command.client, contactName: command.contactName || null,
        contactPhone: command.contactPhone || null, passengers: command.passengers, notes: command.notes || null,
        status: "CONFIRMED", billingMode: "FIXED", currency: command.currency, totalCents: command.totalCents,
        legs, payments: [], destinationSearch: command.legs.map(leg => leg.destination || leg.description).join("\n")
      } });
      await recordEntityAudit(tx, { actor, entity: "SPECIAL_TRIP", entityId: saved.id, entityLabel: saved.client,
        summary: "Viaje especial confirmado durante el corte.", after: saved, json: ["legs"] });
      return { records: [{ id: saved.id }] };
    }
    case "payment": {
      const id = command.reservationId ?? await resultOf(tx, actor, command.reservationOperationId!, command.leg);
      const reservation = await tx.reservation.findUnique({ where: { id }, include: { payment: true } });
      if (!reservation || reservation.totalCents !== (command.expectedTotalCents ?? command.amountCents) ||
          reservation.currency !== (command.expectedCurrency ?? command.currency)) {
        throw new OfflineReview("La reserva o el importe cambió. Revisá el cobro registrado en el equipo.");
      }
      if (!canRegisterManualPayment(reservation.status, reservation.totalCents, reservation.payment)) {
        throw new OfflineReview("La reserva ya tiene un cobro o cambió de estado. Compará el cobro con el que figura en Caja.");
      }
      const approvedAt = new Date(`${command.occurredOn}T12:00:00-03:00`);
      await ensureOpenPeriod(tx, approvedAt);
      const amounts = fullPaymentAmounts(reservation, command);
      if (!amounts) throw new OfflineReview("Falta el importe recibido en la moneda elegida.");
      const payment = { approvedAt, status: "APPROVED", ...amounts,
        method: command.method, externalRef: command.reference || null };
      await tx.payment.upsert({ where: { reservationId: id }, update: payment,
        create: { ...payment, reservationId: id, provider: "MANUAL" } });
      await recordAudit(tx, { actor, entity: "RESERVATION", entityId: id, entityLabel: reservation.code,
        action: "PAYMENT_REGISTERED", summary: "Cobro de reserva registrado durante el corte." });
      return { records: [{ id, code: reservation.code, shortCode: reservation.shortCode }], attachmentTarget: "RESERVATION" };
    }
    case "special-payment": {
      const id = command.tripId ?? await resultOf(tx, actor, command.tripOperationId!);
      const trip = await tx.specialTrip.findUnique({ where: { id } });
      if (!trip || trip.status === "CANCELLED" || trip.billingMode === "INCLUDED" || trip.currency !== (command.expectedCurrency ?? command.currency) ||
          !Array.isArray(trip.payments)) {
        throw new OfflineReview("Cambió el viaje especial. Revisá el cobro.");
      }
      const payments = pagosDelViaje(trip.payments);
      const available = topeDeCobro(trip.totalCents, payments);
      const distinta = command.currency !== trip.currency;
      const aplicado = distinta ? command.appliedCents : command.amountCents;
      if (payments.length !== trip.payments.length || payments.length >= MAX_TRIP_PAYMENTS ||
          payments.some(payment => parseMoney(payment.amount) == null) || !aplicado || (available !== null && aplicado > available)) {
        throw new OfflineReview("El cobro supera el saldo pendiente o hay pagos anteriores para revisar.");
      }
      await ensureOpenPeriod(tx, new Date(`${command.occurredOn}T00:00:00Z`));
      const payment = { id: operation.id, date: command.occurredOn, kind: command.paymentKind,
        amount: centsAsAmount(command.amountCents), note: "", method: command.method,
        ...(distinta && { currency: command.currency, appliedAmount: centsAsAmount(aplicado) }) };
      const updated = await tx.specialTrip.update({ where: { id }, data: { payments: [...trip.payments, payment] as Prisma.InputJsonValue } });
      await recordEntityAudit(tx, { actor, entity: "SPECIAL_TRIP", entityId: id, entityLabel: trip.client,
        summary: "Cobro de viaje especial registrado durante el corte.", before: trip, after: updated, json: ["payments"] });
      return { records: [{ id }], attachmentTarget: "TRIP_PAYMENT" };
    }
    case "expense": {
      const occurredAt = new Date(`${command.occurredOn}T00:00:00Z`);
      await ensureOpenPeriod(tx, occurredAt);
      const entry = await createAccountingEntry({
        category: command.category, amountCents: command.amountCents, occurredAt, currency: "ARS", vendor: command.vendor,
        method: command.method, notes: command.notes, vehicleId: command.vehicleId
      }, actor, tx);
      return { records: [{ id: entry.id }], attachmentTarget: "ENTRY" };
    }
    case "crew":
      await saveOfflineCrew(tx, actor, command);
      return { message: "Asignación actualizada." };
    case "regular-add-vehicle":
      await addOfflineRegularVehicle(tx, actor, command);
      return { message: "Nave sumada a la salida." };
    case "airport-add-vehicle":
      await addOfflineAirportVehicle(tx, actor, command);
      return { message: "Nave sumada." };
    case "airport-flight-new": case "airport-flight-edit": case "airport-group":
      return saveOfflineFlight(tx, actor, command, operation.id);
    case "airport-order-passenger": {
      const detail = await tx.airportReservationDetails.findUnique({ where: { reservationId: command.reservationId },
        include: { flight: true, reservation: { select: { status: true, passengerCount: true, shortCode: true } } } });
      if (!detail?.flight || detail.updatedAt.toISOString() !== command.version || detail.reservation.status === "CANCELLED") {
        throw new OfflineReview("La reserva o su asignación cambió. Revisá la orden actual.");
      }
      if (command.assignmentId) {
        const memberIds = (await vuelosDeLaRecorrida(tx, detail.flight)).map(item => item.id);
        const assignment = await tx.airportVehicleAssignment.findFirst({
          where: { id: command.assignmentId, flightId: { in: memberIds },
            privateReservationId: detail.isPrivate ? command.reservationId : null, vehicle: { isActive: true } },
          include: { vehicle: { select: { _count: { select: { seats: true } } } } }
        });
        if (!assignment) throw new OfflineReview("La nave ya no pertenece a la recorrida.");
        const other = await tx.airportReservationDetails.findMany({
          where: { assignmentId: assignment.id, reservationId: { not: detail.reservationId }, reservation: { status: { not: "CANCELLED" } } },
          select: { reservation: { select: { passengerCount: true } } }
        });
        const needed = other.reduce((count, row) => count + row.reservation.passengerCount, detail.reservation.passengerCount);
        if (needed > butacasParaAeropuerto(assignment.vehicle._count.seats)) {
          throw new OfflineReview("El grupo no entra en la nave elegida. Elegí otra o sumá un refuerzo.");
        }
      }
      const data = { assignmentId: command.assignmentId, routePosition: command.position };
      await tx.airportReservationDetails.update({ where: { id: detail.id }, data });
      await recordEntityAudit(tx, { actor, entity: "RESERVATION", entityId: detail.reservationId,
        entityLabel: detail.reservation.shortCode, summary: "Orden o nave del pasajero ajustados desde la copia local.",
        before: detail, after: { ...detail, ...data } });
      return { message: "Orden de servicio actualizada." };
    }
    case "airport-pickup": {
      const reservation = await tx.airportReservationDetails.findUnique({
        where: { reservationId: command.reservationId }, include: { reservation: { select: { status: true, shortCode: true, code: true } } }
      });
      if (!reservation || !reservation.offlinePickupPending || reservation.updatedAt.toISOString() !== command.version ||
          reservation.reservation.status === "CANCELLED") throw new OfflineReview("El punto de retiro cambió. Volvé a abrir la reserva.");
      const coverage = await getAirportCoverage(tx);
      if (!reservation.isPrivate && coverage.enabled && !airportPickupZoneOf(command.point, coverage)) {
        throw new OfflineReview("La dirección queda fuera de la cobertura. Coordiná otro punto con el pasajero.");
      }
      const data = { pickupAddress: command.address, pickupLatitude: command.point[0], pickupLongitude: command.point[1], offlinePickupPending: false };
      await tx.airportReservationDetails.update({ where: { reservationId: command.reservationId }, data });
      await recordEntityAudit(tx, { actor, entity: "RESERVATION", entityId: command.reservationId, entityLabel: reservation.reservation.shortCode,
        summary: "Punto de retiro verificado. Se conserva el importe acordado.", before: reservation, after: { ...reservation, ...data } });
      return { message: "Retiro verificado." };
    }
  }
}

export async function applyOfflineOperation(actor: PublicUser, operation: ValidatedOfflineOperation) {
  const fingerprint = createHash("sha256").update(JSON.stringify(operation)).digest("hex");
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${operation.id}, 0))`;
    const receipt = await tx.adminOfflineOperation.findUnique({ where: { id: operation.id } });
    if (receipt) {
      if (receipt.actorId !== actor.id || receipt.fingerprint !== fingerprint) {
        throw new OfflineReview("El identificador pertenece a otra operación.");
      }
      return receipt.result as OfflineResult;
    }
    const result = await apply(tx, actor, operation);
    await tx.adminOfflineOperation.create({ data: { id: operation.id, actorId: actor.id, fingerprint, result } });
    return result;
  }, { isolationLevel: "Serializable", timeout: 15_000 });
}
