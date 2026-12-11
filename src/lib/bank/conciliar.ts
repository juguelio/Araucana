import { randomUUID } from "node:crypto";
import { createAccountingEntry, parseAccountingEntryInput } from "@/lib/accounting/service";
import { diffRecords } from "@/lib/audit/diff";
import { recordAudit, type AuditActor } from "@/lib/audit/record";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { pagosDelViaje } from "@/lib/clients/clientes-corporativos";
import { appliedPaymentCents, collectionCurrency } from "@/lib/payments/currency";
import { reservationPriceCents } from "@/lib/booking/admin-price";
import { prisma } from "@/lib/db/prisma";
import { MAX_TRIP_PAYMENTS, topeDeCobro, tripPaymentTotals } from "@/lib/special-trips/data";
import { importeArgentino, importeDeCobroDeViaje, type CandidatoDeCobro } from "./reconcile";
import { leerExtracto, type MovimientoDelBanco } from "./statement";
import { assertMesAbierto } from "@/lib/accounting/cierre";

/**
 * Efectos de la conciliación bancaria: importar un extracto, colgar un movimiento de una reserva
 * (cobro) o de un egreso, o descartarlo.
 *
 * El extracto aporta el importe, la moneda y la fecha. El vínculo conserva el origen del cobro
 * o egreso para seguirlo desde Banco hasta Caja.
 */

function explicarConflictoDeConciliacion(error: unknown): never {
  if (error instanceof Error && "code" in error && (error.code === "P2034" || error.code === "P2002" || error.code === "P2025")) {
    throw new Error("Otra operación modificó la conciliación. Actualizá la bandeja antes de volver a intentarlo.");
  }
  throw error;
}

export type ResumenDeImportacion = {
  format: "OFX" | "CSV";
  total: number;
  nuevos: number;
  repetidos: number;
  sinFecha: number;
};

export async function importarExtracto(input: {
  texto: string;
  fileName: string;
  accountLabel?: string | null;
  actor: AuditActor;
}): Promise<ResumenDeImportacion> {
  const extracto = leerExtracto(input.texto);
  if (extracto.movements.length === 0) {
    throw new Error("No encontramos movimientos en el archivo.");
  }

  const existentes = new Set(
    (
      await prisma.bankTransaction.findMany({
        where: { externalId: { in: extracto.movements.map((m) => m.externalId) } },
        select: { externalId: true }
      })
    ).map((m) => m.externalId)
  );
  const nuevos = extracto.movements.filter((m) => !existentes.has(m.externalId));

  await prisma.$transaction(async (tx) => {
    const importacion = await tx.bankStatementImport.create({
      data: {
        fileName: input.fileName,
        format: extracto.format,
        accountLabel: input.accountLabel?.trim() || extracto.accountLabel,
        importedBy: input.actor.name?.trim() || input.actor.email || null
      }
    });
    if (nuevos.length > 0) {
      await tx.bankTransaction.createMany({
        data: nuevos.map((m) => ({
          externalId: m.externalId,
          importId: importacion.id,
          accountLabel: input.accountLabel?.trim() || extracto.accountLabel,
          postedAt: m.postedAt,
          amountCents: m.amountCents,
          currency: m.currency,
          description: m.description,
          reference: m.reference,
          counterparty: m.counterparty
        }))
      });
    }
    await recordAudit(tx, {
      actor: input.actor,
      action: "IMPORT",
      entity: "BANK_STATEMENT",
      entityId: importacion.id,
      entityLabel: input.fileName,
      summary: `Extracto ${extracto.format}: ${nuevos.length} movimientos nuevos de ${extracto.movements.length}.`
    });
  });

  return {
    format: extracto.format,
    total: extracto.movements.length,
    nuevos: nuevos.length,
    repetidos: extracto.movements.length - nuevos.length,
    sinFecha: 0
  };
}

const PREFIJO_VIAJE = "viaje:";

function importeAplicadoAlConciliar(currency: string, movimiento: { currency: string; amountCents: number }, appliedCents?: number) {
  if (currency === movimiento.currency) return movimiento.amountCents;
  if (!collectionCurrency.safeParse(currency).success || !collectionCurrency.safeParse(movimiento.currency).success) {
    throw new Error("La moneda del movimiento no coincide con la del servicio.");
  }
  if (!appliedCents || !reservationPriceCents.safeParse(appliedCents).success) {
    throw new Error(`Ingresá el equivalente a aplicar en ${currency}.`);
  }
  return appliedCents;
}

/** Las reservas admiten un pago por el total. Los viajes especiales admiten pagos parciales. */
export async function conciliarCobro(input: { transactionId: string; code: string; actor: AuditActor; appliedCents?: number }) {
  const ref = input.code.trim();
  if (ref.toLowerCase().startsWith(PREFIJO_VIAJE)) {
    return conciliarCobroDeViaje({ ...input, tripId: ref.slice(PREFIJO_VIAJE.length), actor: input.actor });
  }
  const code = ref.toUpperCase();

  return prisma.$transaction(async (tx) => {
    const movimiento = await tx.bankTransaction.findUnique({ where: { id: input.transactionId } });
    if (!movimiento) throw new Error("Ese movimiento no existe.");
    if (movimiento.status !== "NEW") throw new Error("Ese movimiento ya está conciliado.");
    if (movimiento.amountCents <= 0) throw new Error("Es un movimiento de salida: no se puede usar para cobrar.");

    const reserva = await tx.reservation.findUnique({
      where: { code },
      select: { id: true, code: true, status: true, totalCents: true, currency: true, payment: { select: { id: true, status: true, amountCents: true, currency: true, appliedCents: true } } }
    });
    if (!reserva) throw new Error(`No encontramos la reserva ${code}.`);
    if (reserva.status === "CANCELLED") throw new Error("La reserva está cancelada.");
    const distinto = reserva.currency !== movimiento.currency;
    const aplicado = importeAplicadoAlConciliar(reserva.currency, movimiento, input.appliedCents);

    const cobrado = reserva.payment?.status === "APPROVED" ? appliedPaymentCents(reserva.currency, reserva.payment) ?? 0 : 0;
    if (reserva.totalCents - cobrado <= 0) throw new Error("Esa reserva ya está cobrada.");

    if (reserva.payment?.status === "APPROVED") {
      throw new Error("La reserva tiene un pago parcial aprobado. Revisá ese pago en Reservas antes de conciliar.");
    }
    if (aplicado !== reserva.totalCents) {
      throw new Error("El importe del depósito debe coincidir con el total de la reserva. Revisá el movimiento antes de conciliar.");
    }

    const diaDelCobro = argentinaDateKey(movimiento.postedAt);
    await assertMesAbierto(new Date(diaDelCobro), tx);

    const datos = {
      status: "APPROVED",
      amountCents: movimiento.amountCents,
      currency: movimiento.currency,
      appliedCents: distinto ? aplicado : null,
      method: "TRANSFER",
      externalRef: movimiento.reference ?? movimiento.externalId,
      // La fecha del banco: es la que decide en qué mes de Contabilidad cae el cobro.
      approvedAt: movimiento.postedAt
    };
    const pago = reserva.payment
      ? await tx.payment.update({ where: { id: reserva.payment.id }, data: datos })
      : await tx.payment.create({ data: { ...datos, reservationId: reserva.id, provider: "MANUAL" } });

    await tx.reservation.update({ where: { id: reserva.id }, data: { status: "CONFIRMED" } });
    await tx.bankTransaction.update({
      where: { id: movimiento.id },
      data: {
        status: "MATCHED",
        matchedKind: "PAYMENT",
        matchedId: pago.id,
        matchedAt: new Date(),
        matchedBy: input.actor.name?.trim() || input.actor.email || null
      }
    });
    await recordAudit(tx, {
      actor: input.actor,
      action: "PAYMENT_APPROVED",
      entity: "RESERVATION",
      entityId: reserva.id,
      entityLabel: reserva.code,
      summary: `Cobro conciliado desde el extracto bancario (${movimiento.description.slice(0, 80)}).`
    });
    return { code: reserva.code, amountCents: movimiento.amountCents };
  }, { isolationLevel: "Serializable" }).catch(explicarConflictoDeConciliacion);
}

/**
 * Cobro de un viaje especial: se agrega un cobro al JSON del viaje, con la fecha del banco.
 *
 * El viaje no tiene un `Payment`: sus cobros son `{ id, date, amount, note, method }` dentro de
 * `SpecialTrip.payments`. Se escribe el importe **del movimiento** (no el total del viaje) porque un
 * viaje se cobra en señas y parciales; el saldo del viaje es el tope.
 */
async function conciliarCobroDeViaje(input: { transactionId: string; tripId: string; actor: AuditActor; appliedCents?: number }) {
  return prisma.$transaction(async (tx) => {
    const movimiento = await tx.bankTransaction.findUnique({ where: { id: input.transactionId } });
    if (!movimiento) throw new Error("Ese movimiento no existe.");
    if (movimiento.status !== "NEW") throw new Error("Ese movimiento ya está conciliado.");
    if (movimiento.amountCents <= 0) throw new Error("Es un movimiento de salida: no se puede usar para cobrar.");

    // Dos movimientos conciliados a la vez sobre el mismo viaje se pisarían el JSON de cobros.
    await tx.$queryRaw`SELECT id FROM "SpecialTrip" WHERE id = ${input.tripId} FOR UPDATE`;
    const viaje = await tx.specialTrip.findUnique({ where: { id: input.tripId } });
    if (!viaje) throw new Error("Ese viaje especial no existe.");
    if (viaje.status === "CANCELLED") throw new Error("El viaje está cancelado.");
    if (viaje.billingMode === "INCLUDED") throw new Error("El viaje está incluido en otro servicio: no se cobra aparte.");
    const distinto = viaje.currency !== movimiento.currency;
    const aplicado = importeAplicadoAlConciliar(viaje.currency, movimiento, input.appliedCents);

    const originales = Array.isArray(viaje.payments) ? viaje.payments : [];
    const pagos = pagosDelViaje(originales);
    if (pagos.length !== originales.length) throw new Error("El viaje tiene un cobro anterior inválido: revisalo antes de conciliar.");
    if (pagos.length >= MAX_TRIP_PAYMENTS) throw new Error("El viaje alcanzó el límite de cobros registrados.");

    const saldo = topeDeCobro(viaje.totalCents, pagos);
    if (saldo !== null && aplicado > saldo) {
      throw new Error(
        `El importe aplicado (${importeArgentino(aplicado)} ${viaje.currency}) supera el saldo del viaje (${importeArgentino(saldo)} ${viaje.currency}).`
      );
    }

    const fecha = argentinaDateKey(movimiento.postedAt);
    await assertMesAbierto(new Date(fecha), tx);
    const pago = {
      id: randomUUID(),
      kind: "PAYMENT" as const,
      // La fecha del banco: el ingreso del viaje cae en el mes en que entró la plata.
      date: fecha,
      amount: importeDeCobroDeViaje(movimiento.amountCents),
      ...(distinto && { currency: movimiento.currency, appliedAmount: importeDeCobroDeViaje(aplicado) }),
      note: ["Conciliado del extracto", movimiento.description].filter(Boolean).join(" · ").slice(0, 500),
      method: "TRANSFER"
    };

    await tx.specialTrip.update({ where: { id: viaje.id }, data: { payments: [...originales, pago] } });
    await tx.bankTransaction.update({
      where: { id: movimiento.id, status: "NEW" },
      data: {
        status: "MATCHED",
        matchedKind: "SPECIAL_TRIP",
        // Se guarda el cobro dentro del viaje: es lo que hay que sacar si se concilió mal.
        matchedId: `${viaje.id}:${pago.id}`,
        matchedAt: new Date(),
        matchedBy: input.actor.name?.trim() || input.actor.email || null
      }
    });
    await recordAudit(tx, {
      actor: input.actor,
      action: "PAYMENT_REGISTERED",
      entity: "SPECIAL_TRIP",
      entityId: viaje.id,
      entityLabel: viaje.client.slice(0, 120),
      summary: `Cobro de ${importeArgentino(movimiento.amountCents)} conciliado desde el extracto bancario (${movimiento.description.slice(0, 80)}).`
    });
    return { code: viaje.client, amountCents: movimiento.amountCents };
  }).catch(explicarConflictoDeConciliacion);
}

/** Egreso: el movimiento pagó algo de la agencia. */
export async function conciliarEgreso(input: {
  transactionId: string;
  category: string;
  notes?: string;
  actor: AuditActor;
}) {
  return prisma.$transaction(async (tx) => {
    const movimiento = await tx.bankTransaction.findUnique({ where: { id: input.transactionId } });
    if (!movimiento) throw new Error("Ese movimiento no existe.");
    if (movimiento.status !== "NEW") throw new Error("Ese movimiento ya está conciliado.");
    if (movimiento.amountCents >= 0) throw new Error("Es un movimiento de entrada: no se puede cargar como egreso.");

    const entrada = parseAccountingEntryInput({
      category: input.category,
      amount: importeArgentino(movimiento.amountCents),
      occurredAt: argentinaDateKey(movimiento.postedAt),
      method: "TRANSFER",
      notes: [input.notes?.trim(), movimiento.description].filter(Boolean).join(" · ").slice(0, 500)
    });

    const entry = await createAccountingEntry({ ...entrada, currency: movimiento.currency }, input.actor, tx);
    await tx.bankTransaction.update({
      where: { id: movimiento.id },
      data: {
        status: "MATCHED",
        matchedKind: "ENTRY",
        matchedId: entry.id,
        matchedAt: new Date(),
        matchedBy: input.actor.name?.trim() || input.actor.email || null
      }
    });
    await recordAudit(tx, {
      actor: input.actor,
      action: "UPDATE",
      entity: "BANK_TRANSACTION",
      entityId: movimiento.id,
      entityLabel: movimiento.description.slice(0, 80),
      summary: `Egreso conciliado desde el extracto (${entrada.category}).`
    });
    return { entryId: entry.id };
  }, { isolationLevel: "Serializable" }).catch(explicarConflictoDeConciliacion);
}

/** Vuelve el movimiento a "sin conciliar" sin tocar el pago ni el egreso que ya generó. */
export async function reabrirMovimiento(input: { transactionId: string; actor: AuditActor }) {
  const movimiento = await prisma.bankTransaction.findUnique({ where: { id: input.transactionId } });
  if (!movimiento) throw new Error("Ese movimiento no existe.");
  if (movimiento.status !== "MATCHED") throw new Error("Ese movimiento no está conciliado.");

  await prisma.$transaction(async (tx) => {
    if (movimiento.matchedKind === "SPECIAL_TRIP" && movimiento.matchedId) {
      const [tripId, paymentId] = movimiento.matchedId.split(":");
      const viaje = await tx.specialTrip.findUnique({ where: { id: tripId }, select: { payments: true } });
      if (Array.isArray(viaje?.payments) && viaje.payments.some(p => p && typeof p === "object" && !Array.isArray(p) && p.id === paymentId)) {
        throw new Error("Este depósito tiene un cobro registrado en el viaje especial. Revisalo allí antes de reabrir.");
      }
    }
    if (movimiento.matchedKind === "PAYMENT" && movimiento.matchedId) {
      const pago = await tx.payment.findUnique({ where: { id: movimiento.matchedId }, select: { status: true } });
      if (pago?.status === "APPROVED") {
        throw new Error("Este depósito tiene un pago aprobado. Revisá el cobro en Reservas antes de reabrir.");
      }
    }
    if (movimiento.matchedKind === "ENTRY" && movimiento.matchedId) {
      const egreso = await tx.accountingEntry.findUnique({ where: { id: movimiento.matchedId }, select: { voidedAt: true } });
      if (egreso && !egreso.voidedAt) {
        throw new Error("Este débito ya generó un egreso. Podés corregirlo en Egresos o anularlo allí antes de reabrir.");
      }
    }
    await tx.bankTransaction.update({
      where: { id: movimiento.id, status: "MATCHED", matchedId: movimiento.matchedId },
      data: { status: "NEW", matchedKind: null, matchedId: null, matchedAt: null, matchedBy: null }
    });
    await recordAudit(tx, {
      actor: input.actor,
      action: "UPDATE",
      entity: "BANK_TRANSACTION",
      entityId: movimiento.id,
      entityLabel: movimiento.description.slice(0, 80),
      summary: "Movimiento reabierto: vuelve a la bandeja de conciliación.",
      changes: diffRecords({ matchedKind: movimiento.matchedKind, matchedId: movimiento.matchedId }, { matchedKind: null, matchedId: null })
    });
  });
}

/** Descarta el movimiento: no es plata de la agencia (o es un traspaso entre cuentas propias). */
export async function ignorarMovimiento(input: { transactionId: string; actor: AuditActor }) {
  const movimiento = await prisma.bankTransaction.findUnique({ where: { id: input.transactionId } });
  if (!movimiento) throw new Error("Ese movimiento no existe.");
  if (movimiento.status === "MATCHED") throw new Error("Primero reabrí el movimiento: está conciliado.");

  await prisma.bankTransaction.update({
    where: { id: movimiento.id, status: movimiento.status },
    data: { status: movimiento.status === "IGNORED" ? "NEW" : "IGNORED" }
  });
  return { status: movimiento.status === "IGNORED" ? "NEW" : "IGNORED" };
}

/**
 * Candidatos para conciliar: reservas y viajes especiales con saldo en la misma moneda.
 *
 * Los viajes entran porque son clientes recurrentes: el mismo nombre vuelve cada mes en el detalle de
 * la transferencia. Su identificador es `viaje:<id>` y, si no tienen precio acordado, se sugieren sólo
 * por nombre —no hay saldo contra el que comparar el importe—.
 */
export async function candidatosDeCobro(currency: string): Promise<CandidatoDeCobro[]> {
  const reservas = await prisma.reservation.findMany({
    where: {
      status: { in: ["CONFIRMED", "PENDING_PAYMENT"] }, currency, totalCents: { gt: 0 },
      OR: [{ payment: { is: null } }, { payment: { status: { not: "APPROVED" } } }]
    },
    select: {
      code: true, shortCode: true, totalCents: true, currency: true, createdAt: true,
      passenger: { select: { firstName: true, lastName: true } },
      airportDetails: { select: { serviceDate: true } },
      chapelcoDetails: { select: { serviceDate: true } },
      schedule: { select: { departureAt: true } }
    },
    orderBy: { createdAt: "desc" },
    take: 200
  });

  const viajes = await prisma.specialTrip.findMany({
    where: { currency, status: { not: "CANCELLED" }, billingMode: { not: "INCLUDED" } },
    select: { id: true, client: true, serviceDate: true, totalCents: true, currency: true, payments: true, invoice: true },
    orderBy: { serviceDate: "desc" },
    take: 200
  });

  const deReservas: CandidatoDeCobro[] = reservas
    .map((r) => {
      const fecha = r.airportDetails?.serviceDate ?? r.chapelcoDetails?.serviceDate ?? r.schedule?.departureAt ?? r.createdAt;
      return {
        kind: "RESERVATION" as const,
        id: r.code,
        code: r.code,
        shortCode: r.shortCode,
        saldoCents: r.totalCents,
        currency: r.currency,
        fecha,
        nombre: `${r.passenger.firstName} ${r.passenger.lastName}`
      };
    });

  const deViajes: CandidatoDeCobro[] = viajes
    .map((v) => {
      const { balance } = tripPaymentTotals(v.totalCents, pagosDelViaje(v.payments));
      const destino = v.client || "Viaje especial";
      return {
        kind: "SPECIAL_TRIP" as const,
        id: `${PREFIJO_VIAJE}${v.id}`,
        code: destino,
        // El viaje no tiene código corto: el nombre del cliente es lo que se busca en el detalle.
        shortCode: "",
        saldoCents: balance,
        currency: v.currency,
        fecha: v.serviceDate,
        nombre: destino,
        aliases: [v.client, v.invoice ?? ""].filter((alias) => alias.trim().length >= 3)
      };
    })
    // Sin precio acordado el saldo es `null`: el viaje se puede cobrar igual, sólo que sin señal de importe.
    .filter((v) => v.saldoCents === null || v.saldoCents > 0);

  return [...deReservas, ...deViajes];
}

export type { MovimientoDelBanco };
