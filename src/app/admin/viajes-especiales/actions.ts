"use server";

import { borrarArchivo, claveDeCobro, prepararComprobante, registrarComprobante } from "@/lib/accounting/attachments";
import { collectionCurrency } from "@/lib/payments/currency";
import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentAdminOrRedirect, getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { pagosDelViaje } from "@/lib/clients/clientes-corporativos";
import { prisma } from "@/lib/db/prisma";
import {
  argentina, assignmentSchema, billingModes, dateOnly, legSchema, localDateTime, MAX_CANCELLATION_REASON, MAX_TRIP_PAYMENTS, MAX_TRIP_POINTS, minutosDeHora, parseMoney,
  normalizarImporteDeCobro, paymentSchema, sinElPago, statuses, topeDeCobro, tripPaymentAppliedCents, tripPaymentTotals
} from "@/lib/special-trips/data";
import { driverAbsenceProblem } from "@/lib/driver/absences";
import { conflictKey, driverConflicts, fleetConflicts, lockFleet, recordAcceptance, type FleetConflict } from "@/lib/special-trips/conflicts";
import { canSaveTripPoints } from "@/lib/special-trips/map-coordinates";
import { itineraryError, lastDay, linkLegs } from "@/lib/special-trips/itinerary";
import { leerRango } from "@/lib/special-trips/rango";
import { listChange, recordEntityAudit } from "@/lib/audit/entity";
import { formatAuditDate } from "@/lib/audit/labels";

export type TripFormResult = { error?: string; conflicts?: FleetConflict[]; confirmation?: string };

class TripError extends Error {}

function readCancellationReason(form: FormData) {
  const reason = form.get("cancellationReason");
  if (typeof reason !== "string" || !reason.trim()) throw new TripError("Ingresá el motivo de la cancelación.");
  if (reason.trim().length > MAX_CANCELLATION_REASON) throw new TripError(`El motivo debe tener hasta ${MAX_CANCELLATION_REASON} caracteres.`);
  return reason.trim();
}

export async function cancelTrip(id: string, version: string | null, _state: TripFormResult, form: FormData): Promise<TripFormResult> {
  const result = await setTripStatus(id, version, "CANCELLED", form);
  if (result.error) return result;
  redirect(`/admin/viajes-especiales/${id}?cancelado=1`);
}

/** La edición rápida conserva la vista, los filtros y la página de la que se abrió el modal. */
export async function changeTripStatus(id: string, version: string, _state: TripFormResult, form: FormData): Promise<TripFormResult> {
  return setTripStatus(id, version, String(form.get("status") ?? ""), form);
}

async function setTripStatus(id: string, version: string | null, status: string, form: FormData): Promise<TripFormResult> {
  const user = await getCurrentReservationsUserOrRedirect();
  if (!Object.hasOwn(statuses, status)) return { error: "Elegí un estado válido." };
  const cancelling = status === "CANCELLED";
  try {
    const cancellationReason = cancelling ? readCancellationReason(form) : null;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SpecialTrip" WHERE id = ${id} FOR UPDATE`;
      const trip = await tx.specialTrip.findUnique({ where: { id } });
      if (cancelling && trip?.status === "CANCELLED" && trip.cancellationReason === cancellationReason) return;
      // La reactivación pasa por la edición completa, que vuelve a revisar los cruces de flota.
      if (!trip || trip.updatedAt.toISOString() !== version || trip.status === "CANCELLED") {
        throw new TripError("El viaje cambió. Actualizá la página antes de cambiar el estado.");
      }
      if (trip.status === status) return;
      const updated = await tx.specialTrip.update({ where: { id }, data: cancelling ? { status, cancellationReason } : { status } });
      await recordEntityAudit(tx, {
        actor: user, action: cancelling ? "CANCEL" : "UPDATE", entity: "SPECIAL_TRIP", entityId: id, entityLabel: trip.client.slice(0, 120),
        summary: cancelling ? "Viaje especial cancelado." : `Estado del viaje cambiado a ${statuses[status as keyof typeof statuses]}.`,
        before: trip, after: updated
      });
    });
  } catch (error) {
    return { error: error instanceof TripError ? error.message : "No pudimos guardar el estado. Intentá nuevamente." };
  }
  const path = `/admin/viajes-especiales/${id}`;
  revalidatePath("/admin/viajes-especiales");
  revalidatePath("/admin/viajes-especiales/semana");
  revalidatePath("/admin/viajes-especiales/dia");
  revalidatePath("/admin/viajes-especiales/mes");
  revalidatePath("/admin/salidas-del-dia");
  revalidatePath("/admin/contabilidad");
  revalidatePath("/admin/reportes");
  revalidatePath(path);
  revalidatePath(`${path}/editar`);
  return {};
}

export async function saveTrip(id: string | null, version: string | null, _state: TripFormResult, form: FormData): Promise<TripFormResult> {
  const user = await getCurrentReservationsUserOrRedirect();
  const value = (name: string) => String(form.get(name) ?? "").trim();
  const creationId = !id && value("creationId") ? value("creationId") : undefined;
  if (creationId && !z.string().uuid().safeParse(creationId).success) return { error: "Volvé a abrir el formulario de alta." };
  let tripId: string;
  try {
    const client = value("client");
    const status = value("status");
    const cancellationReason = status === "CANCELLED" ? readCancellationReason(form) : null;
    const billingMode = value("billingMode");
    const currency = value("currency");
    const invoiceDate = dateOnly(value("invoiceDate"));
    const passengers = value("passengers") ? Number(value("passengers")) : null;
    // Hora de inicio del recorrido: propia del viaje, distinta del turno de la nave (#479).
    const startMinutes = minutosDeHora(value("startTime"));
    if (value("startTime") && startMinutes === null) throw new TripError("Revisá la hora de inicio del recorrido.");
    const contactName = value("contactName");
    const contactPhone = value("contactPhone");
    if (!client || client.length > 500 || !Object.hasOwn(statuses, status)) throw new TripError("Revisá el cliente y el estado.");
    if (passengers !== null && (!Number.isInteger(passengers) || passengers < 1 || passengers > MAX_STORED_PASSENGERS)) throw new TripError("Ingresá una cantidad válida de pasajeros.");
    if (contactName.length > 120) throw new TripError("El nombre de referencia debe tener hasta 120 caracteres.");
    if (contactPhone && (!/^[+\d() .-]{6,32}$/.test(contactPhone) || !/^\d{6,15}$/.test(contactPhone.replace(/\D/g, "")))) {
      throw new TripError("Ingresá un teléfono de contacto válido, con código de área.");
    }
    if (!Object.hasOwn(billingModes, billingMode) || !["ARS", "USD"].includes(currency)) throw new TripError("Revisá las condiciones de cobro.");
    if (value("invoiceDate") && !invoiceDate) throw new TripError("Revisá la fecha de factura.");
    const totalCents = value("total") ? parseMoney(value("total")) : null;
    if ((value("total") || billingMode === "FIXED") && totalCents === null) throw new TripError("Ingresá un importe válido sin separador de miles.");
    if (["UNKNOWN", "INCLUDED"].includes(billingMode) && totalCents !== null) throw new TripError("Dejá el total vacío para esta condición de cobro.");

    const parsedLegs = z.array(legSchema).min(1).max(200).safeParse(JSON.parse(value("legs")));
    if (!parsedLegs.success) {
      if (parsedLegs.error.issues.some(({ path }) => path[1] === "points")) {
        throw new TripError("Revisá los puntos intermedios. Cada punto necesita un lugar. Si cargás una fecha o un importe, deben ser válidos.");
      }
      throw new TripError("Revisá los datos de los recorridos.");
    }
    // Los campos del tramo que la app valida, más lo que el cliente haya cargado de más (#459).
    const legs = linkLegs(parsedLegs.data);
    const error = itineraryError(legs, value("serviceDate"), Boolean(id));
    if (error) throw new TripError(error);
    for (const leg of legs) {
      if ((!leg.origin || !leg.destination) && (leg.legKind || !leg.description.trim())) {
        throw new TripError("Ingresá origen y destino para cada tramo.");
      }
    }
    const fin = !id || legs.at(-1)?.legKind ? lastDay(legs) : "";
    const rango = leerRango(value("serviceDate"), value("endDate") || fin, dateOnly);
    if ("error" in rango) throw new TripError(rango.error);
    if (value("endDate") && value("endDate") < fin) throw new TripError("La fecha de fin es antes del último tramo.");
    const { serviceDate, endDate } = rango;
    const assignments = z.array(assignmentSchema).max(50).parse(JSON.parse(value("assignments"))).map((a) => {
      const startsAt = localDateTime(a.start, argentina);
      const endsAt = localDateTime(a.end, argentina);
      if (!startsAt || !endsAt || endsAt <= startsAt) throw new TripError("Cada ocupación necesita un inicio y un fin posterior.");
      if (a.coDriverId && a.coDriverId === a.driverId) throw new TripError("Los dos choferes deben ser distintos.");
      return { vehicleId: a.vehicleId, driverId: a.driverId || null, coDriverId: a.coDriverId || null, startsAt, endsAt };
    });
    const driversOf = (a: typeof assignments[number]) => [a.driverId, a.coDriverId].filter((id): id is string => !!id);
    const payments = z.array(paymentSchema).max(MAX_TRIP_PAYMENTS).parse(JSON.parse(value("payments")));
    if (payments.some((p) => (parseMoney(p.amount) ?? 0) <= 0 || (p.currency && p.currency !== currency
      ? !p.appliedAmount || !(parseMoney(p.appliedAmount) ?? 0) : p.appliedAmount !== undefined) || ((p.date || p.kind) && !dateOnly(p.date)))) {
      throw new TripError("Revisá las fechas y los importes de los cobros.");
    }

    const result = await prisma.$transaction(async (tx) => {
      if (creationId) {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${creationId}, 0))`;
        const saved = await tx.specialTrip.findUnique({ where: { id: creationId }, select: { id: true } });
        if (saved) return { id: saved.id };
      }
      const assignedVehicles = new Set<string>();
      const assignedDrivers = new Set<string>();
      let previous: Awaited<ReturnType<typeof tx.specialTrip.findUnique>> & { assignments?: typeof assignments } | null = null;
      if (id) {
        await tx.$queryRaw`SELECT id FROM "SpecialTrip" WHERE id = ${id} FOR UPDATE`;
        const current = await tx.specialTrip.findUnique({ where: { id }, include: { assignments: true } });
        if (!current || current.updatedAt.toISOString() !== version) throw new TripError("El viaje cambió. Volvé a abrirlo antes de guardar.");
        if (status === "CANCELLED" && current.status !== "CANCELLED") throw new TripError("Cancelá el viaje desde su ficha.");
        previous = current;
        current.assignments.forEach((a) => {
          assignedVehicles.add(a.vehicleId);
          for (const driver of driversOf(a)) assignedDrivers.add(driver);
        });
        await lockFleet(tx, [...current.assignments, ...assignments].map((a) => a.vehicleId));
      } else {
        await lockFleet(tx, assignments.map((a) => a.vehicleId));
      }
      if (!canSaveTripPoints(legs, previous?.legs)) throw new TripError(`Podés cargar hasta ${MAX_TRIP_POINTS} puntos por tramo o conservar los puntos de un tramo ya importado.`);
      const { paid, balance } = tripPaymentTotals(totalCents, payments);
      const previousPayments = z.array(paymentSchema).parse(previous?.payments ?? []);
      const previousTotals = tripPaymentTotals(previous?.totalCents ?? null, previousPayments);
      if (previous && previous.currency !== currency && previousTotals.paid > 0) {
        throw new TripError("El viaje ya tiene cobros registrados. Conservá la moneda del importe acordado.");
      }
      if (balance !== null && balance < 0 && (previous?.totalCents !== totalCents || paid > previousTotals.paid)) {
        throw new TripError("La suma de los cobros supera el importe acordado.");
      }
      const vehiclesToCheck = [...new Set(assignments.map((a) => a.vehicleId))].filter((vehicleId) => !assignedVehicles.has(vehicleId));
      const driversToCheck = [...new Set(assignments.flatMap(driversOf))].filter((driverId) => !assignedDrivers.has(driverId));
      const [vehicleCount, driverCount] = await Promise.all([
        tx.vehicle.count({ where: { id: { in: vehiclesToCheck }, isActive: true, kind: { not: "UTILITARIO" } } }),
        tx.user.count({ where: { id: { in: driversToCheck }, isActive: true, role: "DRIVER" } })
      ]);
      if (vehicleCount !== vehiclesToCheck.length || driverCount !== driversToCheck.length) throw new TripError("Elegí naves y choferes activos.");
      const previousAssignments = previous?.assignments ?? [];
      const changed = assignments.filter((a) => !previousAssignments.some((p) =>
        p.vehicleId === a.vehicleId && p.driverId === a.driverId && (p.coDriverId ?? null) === a.coDriverId && +p.startsAt === +a.startsAt && +p.endsAt === +a.endsAt
      ));
      const toCheck = previous?.status === "CANCELLED" ? assignments : changed;
      const conflicts: FleetConflict[] = [];
      if (status !== "CANCELLED") {
        for (const driver of [...new Set(toCheck.flatMap(driversOf))].sort()) {
          await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${driver} FOR NO KEY UPDATE`;
        }
        for (const a of toCheck) {
          if (assignments.some(b => b !== a && a.startsAt < b.endsAt && a.endsAt > b.startsAt &&
            (a.vehicleId === b.vehicleId || driversOf(a).some(driver => driversOf(b).includes(driver))))) {
            throw new TripError("Una nave o un chofer se repite en horarios superpuestos.");
          }
          conflicts.push(...await fleetConflicts(tx, a, id ?? undefined));
          for (const driverId of driversOf(a)) {
            const interval = { ...a, driverId };
            const absence = await driverAbsenceProblem(tx, interval);
            if (absence) throw new TripError(absence);
            conflicts.push(...await driverConflicts(tx, interval, undefined, id ?? undefined));
          }
        }
      }
      const unique = [...new Map(conflicts.map((c) => [c.href + c.id, c])).values()];
      const confirmation = conflictKey(unique, assignments);
      if (unique.length && value("confirmation") !== confirmation) return { conflicts: unique, confirmation };

      const data = {
        client, serviceDate, endDate, startMinutes, passengers, status, cancellationReason, billingMode, currency, totalCents, legs, payments,
        destinationSearch: legs.map((leg) => leg.destination || leg.description).join("\n"),
        contact: value("contact").slice(0, 500) || null,
        contactName: contactName || null, contactPhone: contactPhone || null, notes: value("notes").slice(0, 12000) || null,
        supplier: value("supplier").slice(0, 500) || null, invoice: value("invoice").slice(0, 500) || null,
        invoiceDate, paymentStatus: value("paymentStatus").slice(0, 500) || null
      };
      const trip = id
        ? await tx.specialTrip.update({ where: { id }, data: {
            ...data,
            ...(changed.length || previousAssignments.length !== assignments.length
              ? { assignments: { deleteMany: {}, createMany: { data: assignments } } } : {})
          } })
        : await tx.specialTrip.create({ data: { id: creationId, ...data, assignments: { createMany: { data: assignments } } } });
      await recordAcceptance(tx, "SPECIAL", trip.id, user.id, unique);

      // Auditoría en la misma transacción. Las ocupaciones se guardan legibles: nave, chofer y horario.
      const involved = [...(previous?.assignments ?? []), ...assignments];
      const [vehicleNames, driverNames] = await Promise.all([
        tx.vehicle.findMany({ where: { id: { in: involved.map((a) => a.vehicleId) } }, select: { id: true, name: true } }),
        tx.user.findMany({ where: { id: { in: involved.flatMap((a) => a.driverId ?? []) } }, select: { id: true, name: true, email: true } })
      ]);
      const describe = (a: { vehicleId: string; driverId: string | null; startsAt: Date; endsAt: Date }) => {
        const vehicle = vehicleNames.find((v) => v.id === a.vehicleId)?.name ?? a.vehicleId;
        const driver = driverNames.find((d) => d.id === a.driverId);
        return `${vehicle}${driver ? ` (${driver.name ?? driver.email})` : ""} ${formatAuditDate(a.startsAt)} a ${formatAuditDate(a.endsAt)}`;
      };
      const assignmentChange = listChange(previous ? (previous.assignments ?? []).map(describe) : null, assignments.map(describe));
      await recordEntityAudit(tx, {
        actor: user, entity: "SPECIAL_TRIP", entityId: trip.id, entityLabel: trip.client.slice(0, 120),
        summary: id ? "Viaje especial editado." : "Viaje especial creado.",
        before: previous, after: trip, json: ["legs", "payments"],
        extra: assignmentChange ? { assignments: assignmentChange } : undefined
      });
      return { id: trip.id };
    });
    if (!result.id) return result;
    tripId = result.id;
  } catch (error) {
    return { error: error instanceof TripError ? error.message : "No pudimos guardar. Revisá los datos e intentá nuevamente." };
  }

  revalidatePath("/admin/viajes-especiales");
  revalidatePath("/admin/viajes-especiales/semana");
  revalidatePath("/admin/viajes-especiales/dia");
  revalidatePath("/admin/viajes-especiales/mes");
  revalidatePath("/admin/salidas-del-dia");
  revalidatePath("/admin/contabilidad");
  revalidatePath("/admin/reportes");
  if (!id) revalidatePath("/admin/reservas/nueva");
  const detailPath = `/admin/viajes-especiales/${tripId}`;
  revalidatePath(detailPath);
  revalidatePath(`${detailPath}/editar`);
  redirect(`${detailPath}?guardado=1`);
}

export async function addTripPayment(
  id: string, operationId: string, _state: TripFormResult, form: FormData
): Promise<TripFormResult> {
  const user = await getCurrentReservationsUserOrRedirect();
  const result = await guardarCobro(id, operationId, form, user);
  if (result.error) return result;
  redirect(`/admin/viajes-especiales/${id}?cobro=1#facturacion`);
}

export async function registrarCobroContable(id: string, operationId: string, cuenta: string, _state: TripFormResult, form: FormData): Promise<TripFormResult> {
  const user = await getCurrentAdminOrRedirect();
  const result = await guardarCobro(id, operationId, form, user);
  if (result.error) return result;
  const enviados = new URLSearchParams(cuenta);
  const regreso = new URLSearchParams({ seccion: "viajes", notice: "Cobro registrado." });
  for (const campo of ["cliente", "month", "anio", "q", "orden"]) {
    const valor = enviados.get(campo);
    if (valor) regreso.set(campo, valor);
  }
  redirect(`/admin/contabilidad?${regreso}#cont-cc-cliente`);
}

/**
 * Corregir un cobro ya cargado (7-dic): el importe mal tipeado, la fecha o la forma de pago. Reusa la
 * validación del alta y deja el antes/después en la auditoría. El cobro conserva su `id`, así que las
 * pantallas que lo referencian (y la idempotencia por `operationId`) no se rompen.
 */
export async function editarCobroAction(
  id: string, paymentId: string, cuenta: string | undefined, _state: TripFormResult, form: FormData
): Promise<TripFormResult> {
  // Mismo permiso que el alta del cobro: quien puede cargarlo puede corregirlo.
  const user = await getCurrentReservationsUserOrRedirect();
  const parsed = paymentSchema.safeParse({
    id: paymentId, kind: form.get("kind"), date: form.get("date"),
    amount: normalizarImporteDeCobro(String(form.get("amount") ?? "")),
    note: form.get("note"), method: form.get("method") ?? undefined
  });
  const amountCents = parsed.success ? parseMoney(parsed.data.amount) : null;
  if (!parsed.success || !amountCents || !dateOnly(parsed.data.date)) return { error: "Ingresá una fecha y un importe de cobro válidos." };


  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SpecialTrip" WHERE id = ${id} FOR UPDATE`;
      const trip = await tx.specialTrip.findUnique({ where: { id } });
      if (!trip) throw new TripError("El viaje ya no existe.");
      if (trip.status === "CANCELLED" || trip.billingMode === "INCLUDED") throw new TripError("Este viaje está cancelado o incluido en otro servicio.");
      const originales = z.array(paymentSchema).safeParse(trip.payments);
      if (!originales.success) throw new TripError("Hay un cobro anterior con datos inválidos. Revisá el viaje antes de continuar.");
      if (!originales.data.some((payment) => payment.id === paymentId)) throw new TripError("Ese cobro ya no estaba en el viaje.");
      const corregido = cobroConMoneda(form, trip.currency, parsed.data, amountCents);
      const tope = topeDeCobro(trip.totalCents, originales.data, paymentId);
      if (tope !== null && (tripPaymentAppliedCents(corregido) ?? 0) > tope) throw new TripError("El cobro supera el saldo pendiente.");
      const pagos = originales.data.map((payment) => (payment.id === paymentId ? corregido : payment));
      const updated = await tx.specialTrip.update({ where: { id }, data: { payments: pagos } });
      await recordEntityAudit(tx, {
        actor: user, entity: "SPECIAL_TRIP", entityId: id, entityLabel: trip.client.slice(0, 120),
        summary: "Cobro del viaje especial corregido.", before: trip, after: updated, json: ["payments"]
      });
    });
  } catch (error) {
    return { error: error instanceof TripError ? error.message : "No pudimos corregir el cobro. Intentá nuevamente." };
  }

  revalidatePath(`/admin/viajes-especiales/${id}`);
  revalidatePath("/admin/contabilidad");
  revalidatePath("/admin/reportes");
  redirect(destinoDeVuelta(id, cuenta, "Cobro corregido."));
}

/** A dónde volver después de tocar un cobro: la ficha del viaje o la cuenta del cliente en Contabilidad. */
function destinoDeVuelta(id: string, cuenta: string | undefined, aviso: string): string {
  if (!cuenta) return `/admin/viajes-especiales/${id}?aviso=${encodeURIComponent(aviso)}#facturacion`;
  const regreso = new URLSearchParams(cuenta);
  regreso.set("notice", aviso);
  return `/admin/contabilidad?${regreso}#cont-cc-cliente`;
}

function cobroConMoneda(form: FormData, tripCurrency: string, payment: z.infer<typeof paymentSchema>, amountCents: number) {
  if (form.get("currency") !== tripCurrency) throw new TripError("La moneda del viaje cambió. Volvé a abrir la ficha.");
  const currency = collectionCurrency.safeParse(form.get("paymentCurrency") ?? tripCurrency);
  if (!currency.success) throw new TripError("Elegí pesos o dólares.");
  const datos = { ...payment, amount: (amountCents / 100).toFixed(2) };
  if (currency.data === tripCurrency) return datos;
  const aplicado = parseMoney(normalizarImporteDeCobro(String(form.get("appliedAmount") ?? "")));
  if (!aplicado) throw new TripError("Ingresá el equivalente en la moneda del viaje.");
  return { ...datos, currency: currency.data, appliedAmount: (aplicado / 100).toFixed(2) };
}

async function guardarCobro(id: string, operationId: string, form: FormData, user: Awaited<ReturnType<typeof getCurrentReservationsUserOrRedirect>>): Promise<TripFormResult> {
  const parsed = paymentSchema.safeParse({
    id: operationId, kind: form.get("kind"), date: form.get("date"),
    amount: normalizarImporteDeCobro(String(form.get("amount") ?? "")), note: form.get("note"), method: form.get("method") ?? undefined
  });
  const amountCents = parsed.success ? parseMoney(parsed.data.amount) : null;
  if (!parsed.success || !amountCents || !dateOnly(parsed.data.date)) return { error: "Ingresá una fecha y un importe de cobro válidos." };

  const file = form.get("receipt");
  let archivo: Awaited<ReturnType<typeof prepararComprobante>> | undefined;
  if (file instanceof File && (file.size || file.name)) {
    try {
      archivo = await prepararComprobante("TRIP_PAYMENT", claveDeCobro(id, operationId), file);
    } catch {
      return { error: "No pudimos guardar el comprobante. Revisá el archivo y volvé a registrar el cobro." };
    }
  }
  try {
    const nuevo = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SpecialTrip" WHERE id = ${id} FOR UPDATE`;
      const trip = await tx.specialTrip.findUnique({ where: { id } });
      if (!trip) throw new TripError("El viaje ya no existe.");
      const originales = trip.payments;
      if (!Array.isArray(originales)) throw new TripError("Revisá los pagos anteriores de este viaje antes de registrar otro.");
      if (originales.some((item) => item && typeof item === "object" && !Array.isArray(item) && item.id === operationId)) return false;
      const payments = pagosDelViaje(originales);
      if (payments.length !== originales.length || payments.some((p) => parseMoney(p.amount) == null)) {
        throw new TripError("Hay un cobro anterior con importe inválido. Revisá el viaje antes de continuar.");
      }
      if (trip.status === "CANCELLED" || trip.billingMode === "INCLUDED") throw new TripError("Este viaje está cancelado o incluido en otro servicio.");
      const payment = cobroConMoneda(form, trip.currency, parsed.data, amountCents);
      // Sin precio acordado no hay tope: el cobro puede llegar antes de que se confirme el precio, y
      // bloquearlo por «saldo 0» dejaba viajes imposibles de cobrar (7-dic).
      const tope = topeDeCobro(trip.totalCents, payments);
      if (form.has("expectedBalance") && tope !== Number(form.get("expectedBalance"))) {
        throw new TripError("El saldo cambió. Volvé a abrir la ficha antes de cobrarlo.");
      }
      if (tope !== null && (tripPaymentAppliedCents(payment) ?? 0) > tope) throw new TripError("El cobro supera el saldo pendiente.");
      if (payments.length >= MAX_TRIP_PAYMENTS) throw new TripError("El viaje alcanzó el límite de cobros registrados.");
      const updated = await tx.specialTrip.update({ where: { id }, data: { payments: [...originales, payment] } });
      if (archivo) await registrarComprobante(tx, archivo, user);
      await recordEntityAudit(tx, {
        actor: user, entity: "SPECIAL_TRIP", entityId: id, entityLabel: trip.client.slice(0, 120),
        summary: payment.kind === "DEPOSIT" ? "Seña del viaje especial registrada." : "Pago del viaje especial registrado.",
        before: trip, after: updated, json: ["payments"]
      });
      return true;
    });
    if (!nuevo && archivo) await borrarArchivo(archivo.storageKey);
  } catch (error) {
    if (archivo) await borrarArchivo(archivo.storageKey);
    return { error: error instanceof TripError ? error.message : "No pudimos registrar el cobro. Intentá nuevamente." };
  }

  const path = `/admin/viajes-especiales/${id}`;
  revalidatePath(path);
  revalidatePath(`${path}/editar`);
  revalidatePath("/admin/contabilidad");
  revalidatePath("/admin/reportes");
  revalidatePath("/admin/contabilidad/caja");
  return {};
}

/**
 * «Marcar pagado» desde la ficha: registra un cobro por todo el saldo pendiente, con la fecha y la
 * forma de pago que se eligen. En producción hay $347 M facturados en viajes especiales y apenas
 * $1,4 M con cobro cargado: la plata no se puede rastrear porque nadie carga el pago, no porque falte
 * el campo. Pasa por `guardarCobro`, así hereda los mismos guardados (saldo, moneda, auditoría) y la
 * idempotencia por `operationId`.
 */
export async function marcarViajePagadoAction(form: FormData): Promise<void> {
  const user = await getCurrentReservationsUserOrRedirect();
  const id = String(form.get("id") ?? "");
  const operationId = String(form.get("operationId") ?? "");
  const volver = (texto: string) => `/admin/viajes-especiales/${id}?aviso=${encodeURIComponent(texto)}#facturacion`;
  if (!id || !operationId) redirect(volver("No pudimos identificar el viaje."));

  const trip = await prisma.specialTrip.findUnique({
    where: { id },
    select: { totalCents: true, payments: true, currency: true, status: true }
  });
  if (!trip) redirect(volver("El viaje ya no existe."));
  if (trip.status === "CANCELLED") redirect(volver("El viaje está cancelado."));

  const payments = pagosDelViaje(trip.payments);
  const { balance } = tripPaymentTotals(trip.totalCents, payments);
  if (balance === null) redirect(volver("Cargá el precio del viaje antes de marcarlo pagado."));
  if (balance <= 0) redirect(volver("El viaje ya está pago."));

  const datos = new FormData();
  const expectedCurrency = String(form.get("expectedCurrency") ?? trip.currency);
  if (expectedCurrency !== trip.currency) redirect(volver("La moneda del viaje cambió. Volvé a abrir la ficha."));
  const receivedCurrency = String(form.get("paymentCurrency") ?? trip.currency);
  const distinta = receivedCurrency !== trip.currency;
  datos.set("currency", trip.currency);
  datos.set("paymentCurrency", receivedCurrency);
  datos.set("expectedBalance", String(balance));
  if (distinta) datos.set("appliedAmount", (balance / 100).toFixed(2));
  datos.set("kind", "PAYMENT");
  datos.set("date", String(form.get("date") ?? "").trim() || new Date().toISOString().slice(0, 10));
  datos.set("amount", distinta ? String(form.get("paymentAmount") ?? "") : (balance / 100).toFixed(2));
  datos.set("method", String(form.get("method") ?? "").trim());
  datos.set("note", "Saldo completo");
  const receipt = form.get("receipt");
  if (receipt instanceof File) datos.set("receipt", receipt);

  const result = await guardarCobro(id, operationId, datos, user);
  if (result.error) redirect(volver(result.error));
  redirect(volver("Viaje marcado como pagado."));
}

/**
 * Elimina un cobro cargado por error (importe, fecha o forma de pago equivocados). Es el «update» que
 * faltaba: antes un cobro mal cargado sólo se podía corregir entrando a editar el viaje entero.
 * Queda registrado en la auditoría del viaje con el antes y el después del JSON de cobros.
 */
export async function eliminarCobroAction(form: FormData): Promise<void> {
  const user = await getCurrentReservationsUserOrRedirect();
  const id = String(form.get("id") ?? "");
  const paymentId = String(form.get("paymentId") ?? "");
  const cuenta = String(form.get("cuenta") ?? "");
  const volver = (texto: string) => destinoDeVuelta(id, cuenta || undefined, texto);
  if (!id || !paymentId) redirect(volver("No encontramos el cobro a eliminar."));

  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "SpecialTrip" WHERE id = ${id} FOR UPDATE`;
      const trip = await tx.specialTrip.findUnique({ where: { id } });
      if (!trip) throw new TripError("El viaje ya no existe.");
      // Se parsea con el schema, no con `pagosDelViaje`: ese helper devuelve sólo importe, fecha,
      // nota, forma de pago y tipo, así que perdía el `id` y la eliminación no encontraba el cobro.
      const originales = z.array(paymentSchema).safeParse(trip.payments);
      if (!originales.success) throw new TripError("Hay un cobro anterior con datos inválidos. Revisá el viaje antes de continuar.");
      const restantes = sinElPago(originales.data, paymentId);
      if (restantes.length === originales.data.length) throw new TripError("Ese cobro ya no estaba en el viaje.");
      const updated = await tx.specialTrip.update({ where: { id }, data: { payments: restantes } });
      await recordEntityAudit(tx, {
        actor: user, entity: "SPECIAL_TRIP", entityId: id, entityLabel: trip.client.slice(0, 120),
        summary: "Cobro del viaje especial eliminado.", before: trip, after: updated, json: ["payments"]
      });
    });
  } catch (error) {
    redirect(volver(error instanceof TripError ? error.message : "No pudimos eliminar el cobro. Intentá nuevamente."));
  }

  const path = `/admin/viajes-especiales/${id}`;
  revalidatePath(path);
  revalidatePath(`${path}/editar`);
  revalidatePath("/admin/contabilidad");
  revalidatePath("/admin/reportes");
  redirect(volver("Cobro eliminado. El saldo del viaje se actualizó."));
}
