import { Prisma, type AgencyPassengerChange } from "@prisma/client";
import { ApiError } from "@/lib/api/responses";
import { prisma } from "@/lib/db/prisma";
import { dateOnly, emptyLeg, legSchema, localDateTime, localInput, minutosDeHora } from "@/lib/special-trips/data";
import { leerRango } from "@/lib/special-trips/rango";
import type { AgencyAccess } from "./access";
import type { AgencyTripReceipt, CreateAgencyTrip, PassengerChange, ReceivedChange } from "./contract";

const receiptSelect = {
  reference: true,
  trip: { select: { id: true, passengers: true, status: true, legs: true, firstVehicleAssignedAt: true } },
  changes: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] }
} satisfies Prisma.AgencyTripLinkSelect;

const states = { PENDING: "pendiente", APPLIED: "aplicado", SUPERSEDED: "sustituido", REJECTED: "rechazado" } as const;

function changeReceipt(row: AgencyPassengerChange): ReceivedChange {
  return {
    numero: row.id, clave: row.requestKey, pasajeros: row.passengers, estado: states[row.status],
    creado: row.createdAt.toISOString(), resuelto: row.resolvedAt?.toISOString() ?? null
  };
}

async function readReceipt(tx: Prisma.TransactionClient, integrationId: string, reference: string): Promise<AgencyTripReceipt | null> {
  const link = await tx.agencyTripLink.findUnique({
    where: { integrationId_reference: { integrationId, reference } }, select: receiptSelect
  });
  if (!link) return null;
  const { trip } = link;
  const legs = Array.isArray(trip.legs) ? trip.legs.flatMap(item => legSchema.safeParse(item).data ?? []) : [];
  return {
    numero: trip.id, referencia: link.reference, pasajeros: trip.passengers, estado: trip.status,
    primeraNaveAsignada: trip.firstVehicleAssignedAt !== null,
    tramos: legs.map(leg => ({
      origen: leg.origin, destino: leg.destination, descripcion: leg.description, salida: leg.departure,
      llegada: leg.arrival, zona: leg.zone, zonaLlegada: leg.arrivalZone ?? leg.zone, pais: leg.country
    })),
    pedidos: link.changes.map(changeReceipt)
  };
}

const missing = () => new ApiError("REFERENCIA_LIBRE", "La referencia está libre para esta agencia.", 404);

// La corrección, la revisión administrativa y la primera asignación se ordenan en la fila del viaje.
async function lockAgencyTrip(tx: Prisma.TransactionClient, integrationId: string, reference: string) {
  const [trip] = await tx.$queryRaw<{ id: string; firstVehicleAssignedAt: Date | null }[]>`
    SELECT t."id", t."firstVehicleAssignedAt" FROM "SpecialTrip" t
    JOIN "AgencyTripLink" l ON l."tripId" = t."id"
    WHERE l."integrationId" = ${integrationId} AND l."reference" = ${reference} FOR NO KEY UPDATE OF t`;
  return trip;
}

export async function getAgencyTrip(access: AgencyAccess, reference: string) {
  const trip = await prisma.$transaction(tx => readReceipt(tx, access.id, reference), {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead
  });
  if (!trip) throw missing();
  return trip;
}

export async function createAgencyTrip(access: AgencyAccess, input: CreateAgencyTrip) {
  const { referencia, pasajeros, tramos } = input;
  return prisma.$transaction(async tx => {
    // La referencia existe antes que el viaje. Ambos canales toman el mismo bloqueo, incluso en el primer envío.
    const key = JSON.stringify([access.id, referencia]);
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    if (await lockAgencyTrip(tx, access.id, referencia)) {
      return { viaje: (await readReceipt(tx, access.id, referencia))!, created: false };
    }

    const legs = tramos.map(leg => ({
      ...emptyLeg, origin: leg.origen, destination: leg.destino, description: leg.descripcion, country: leg.pais,
      zone: leg.zona, arrivalZone: leg.zonaLlegada ?? leg.zona, departure: leg.salida, arrival: leg.llegada
    }));
    const startInArgentina = localInput(localDateTime(legs[0].departure, legs[0].zone)!);
    // La ficha guarda el día local de la salida y expresa startMinutes en hora argentina.
    const firstDay = legs[0].departure.slice(0, 10);
    const lastDay = legs.reduce((latest, leg) => {
      const day = (leg.arrival || leg.departure).slice(0, 10);
      return day > latest ? day : latest;
    }, firstDay);
    const range = leerRango(firstDay, lastDay, dateOnly);
    if ("error" in range) throw new ApiError("DATOS_INVALIDOS", range.error, 400, { tramos: range.error });
    await tx.specialTrip.create({ data: {
      client: access.agencyName, passengers: pasajeros, status: "PENDING", billingMode: "UNKNOWN", currency: "ARS", payments: [],
      ...range, startMinutes: minutosDeHora(startInArgentina.slice(11)),
      legs, destinationSearch: legs.map(leg => leg.destination || leg.description).join("\n"),
      agencyLink: { create: { integrationId: access.id, reference: referencia } }
    } });
    return { viaje: (await readReceipt(tx, access.id, referencia))!, created: true };
  });
}

export async function changeAgencyPassengers(access: AgencyAccess, reference: string, input: PassengerChange) {
  return prisma.$transaction(async tx => {
    const trip = await lockAgencyTrip(tx, access.id, reference);
    if (!trip) throw missing();
    const { clave: requestKey, pasajeros: passengers } = input;
    const tripId = trip.id;
    let change = await tx.agencyPassengerChange.findUnique({ where: { tripId_requestKey: { tripId, requestKey } } });
    if (change && change.passengers !== passengers) {
      throw new ApiError("CLAVE_REUTILIZADA", "Esa clave ya corresponde a otra cantidad de pasajeros.", 409);
    }
    if (!change) {
      const now = new Date();
      if (trip.firstVehicleAssignedAt) {
        await tx.agencyPassengerChange.updateMany({
          where: { tripId, status: "PENDING" }, data: { status: "SUPERSEDED", resolvedAt: now }
        });
      } else {
        await tx.specialTrip.update({ where: { id: tripId }, data: { passengers } });
      }
      change = await tx.agencyPassengerChange.create({ data: {
        tripId, requestKey, passengers, requestedBy: access.agencyName, createdAt: now,
        status: trip.firstVehicleAssignedAt ? "PENDING" : "APPLIED", resolvedAt: trip.firstVehicleAssignedAt ? null : now
      } });
    }
    return { viaje: (await readReceipt(tx, access.id, reference))!, pedido: changeReceipt(change) };
  });
}

export async function reviewAgencyChange(tripId: string, changeId: string, decision: "APPLIED" | "REJECTED", reviewer: string) {
  await prisma.$transaction(async tx => {
    const [trip] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "SpecialTrip" WHERE "id" = ${tripId} FOR NO KEY UPDATE`;
    const change = await tx.agencyPassengerChange.findFirst({ where: { tripId, id: changeId } });
    if (!trip || !change) throw new ApiError("PEDIDO_DESCONOCIDO", "No se encontró el pedido en este viaje.", 404);
    if (change.status === decision) return;
    if (change.status !== "PENDING") {
      throw new ApiError("PEDIDO_ACTUALIZADO", "El pedido cambió. Revisá la última cantidad solicitada.", 409);
    }
    if (decision === "APPLIED") {
      await tx.specialTrip.update({ where: { id: tripId }, data: { passengers: change.passengers } });
    }
    await tx.agencyPassengerChange.update({ where: { id: changeId }, data: {
      status: decision, resolvedBy: reviewer, resolvedAt: new Date()
    } });
  });
}
