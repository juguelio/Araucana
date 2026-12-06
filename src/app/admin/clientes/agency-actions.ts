"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentAdminOrRedirect, getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { recordAudit } from "@/lib/audit/record";
import { AccountInputError, airportNetUnitCents, checkCollections, currencies, hundredths, serviceKinds, settlementKinds } from "@/lib/clients/agency-account";

export type AccountFormState = { error?: string; saved?: string };
const field = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

function pendingCollector(data: FormData) {
  const who = field(data, "pendingCollector");
  if (who !== "HERE" && who !== "AGENCY") throw new AccountInputError("Indicá quién cobra el saldo del pasajero.");
  return who === "AGENCY";
}

function completed(saved: string) {
  revalidatePath("/admin/clientes");
  return { saved };
}

function failure(error: unknown): AccountFormState {
  if (error instanceof AccountInputError) return { error: error.message };
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return { error: "Ya existe ese registro. Revisá la ficha antes de volver a cargarlo." };
  }
  console.error("Cuenta corriente de agencia", error instanceof Error ? error.name : "Error");
  return { error: "No se pudo guardar. Volvé a abrir la ficha e intentá nuevamente." };
}

export async function addAgencyService(agencyName: string, _: AccountFormState, data: FormData) {
  await getCurrentReservationsUserOrRedirect();
  const name = field(data, "name");
  if (!name || name.length > 120) return { error: "Ingresá un nombre de servicio de hasta 120 caracteres." };
  try {
    await prisma.agencyService.create({ data: { agencyName, name, nameKey: name.toLowerCase() } });
  } catch (error) { return failure(error); }
  return completed("Servicio agregado al catálogo.");
}

export async function changeAgencyRate(agencyName: string, _: AccountFormState, data: FormData) {
  await getCurrentAdminOrRedirect();
  try {
    const commissionBps = hundredths(field(data, "commission"), "comisión", 10000);
    await prisma.referralAgency.update({ where: { name: agencyName }, data: { commissionBps } });
  } catch (error) { return failure(error); }
  return completed("Comisión actualizada para los próximos servicios.");
}

export async function addAgencyMovement(agencyName: string, id: string, _: AccountFormState, data: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  try {
    const kind = z.enum([...serviceKinds, ...settlementKinds]).safeParse(field(data, "kind"));
    const currency = z.enum(currencies).safeParse(field(data, "currency"));
    const date = z.iso.date().safeParse(field(data, "date"));
    if (!z.uuid().safeParse(id).success || !kind.success || !currency.success || !date.success) {
      throw new AccountInputError("Revisá el tipo de movimiento, la moneda y la fecha.");
    }
    const transfer = kind.data === "AIRPORT_TRANSFER";
    const service = transfer || kind.data === "OUR_SERVICE" || kind.data === "AGENCY_SERVICE";
    const passengerCount = transfer ? Number(field(data, "passengers")) : null;
    const netUnitCents = transfer ? airportNetUnitCents : null;
    if (transfer && (currency.data !== "ARS" || !passengerCount || !Number.isSafeInteger(passengerCount) || passengerCount < 1)) {
      throw new AccountInputError("El traslado se liquida en pesos. Indicá la cantidad de pasajeros.");
    }
    const net = (passengerCount ?? 0) * (netUnitCents ?? 0);
    const extra = transfer ? hundredths(field(data, "extra") || "0", "adicional de la agencia") : 0;
    const totalCents = transfer ? net + extra : hundredths(field(data, "total"), "importe");
    if (totalCents > 2_147_483_647) throw new AccountInputError("El importe del traslado supera el máximo.");
    if (!totalCents) throw new AccountInputError("El importe tiene que ser mayor que cero.");
    const commissionBps = service && !transfer ? hundredths(field(data, "commission"), "comisión", 10000) : 0;
    const collectedHereCents = service ? hundredths(field(data, "here") || "0", "cobro de Araucana") : 0;
    const collectedThereCents = service ? hundredths(field(data, "there") || "0", "cobro de la agencia") : 0;
    checkCollections(totalCents, collectedHereCents, collectedThereCents);
    const pendingWithAgency = service && pendingCollector(data);
    const reference = field(data, "reference");
    if (reference.length > 140) throw new AccountInputError("La referencia admite hasta 140 caracteres.");
    await prisma.$transaction(async tx => {
      let description = transfer ? "Traslado al aeropuerto" : field(data, "description");
      const reservationId = transfer || kind.data === "OUR_SERVICE" ? field(data, "reservationId") || null : null;
      let shortCode: string | undefined;
      if (reservationId) {
        const booking = await tx.reservation.findFirst({ where: { id: reservationId, referredBy: agencyName, cancelledAt: null, status: { not: "CANCELLED" } }, select: { shortCode: true, currency: true, totalCents: true, bookingMode: true, passengerCount: true } });
        if (!booking || (booking.bookingMode === "AIRPORT") !== transfer
          || (transfer ? booking.passengerCount !== passengerCount : booking.currency !== currency.data || booking.totalCents !== totalCents)) {
          throw new AccountInputError("Revisá el importe, la moneda y la agencia de la reserva elegida.");
        }
        shortCode = booking.shortCode;
      }
      if (kind.data === "AGENCY_SERVICE") {
        const catalog = await tx.agencyService.findFirst({ where: { id: field(data, "serviceId"), agencyName } });
        if (!catalog) throw new AccountInputError("Elegí un servicio del catálogo de esta agencia.");
        description = catalog.name;
      }
      if (!description || description.length > 160) throw new AccountInputError("Ingresá un concepto de hasta 160 caracteres.");
      const movement = await tx.agencyMovement.create({ data: {
        id, agencyName, kind: kind.data, currency: currency.data, date: new Date(date.data), description,
        reference: [shortCode, reference].filter(Boolean).join(" · ") || null, reservationId,
        totalCents, commissionBps, passengerCount, netUnitCents, collectedHereCents, collectedThereCents, pendingWithAgency
      } });
      await recordAudit(tx, { actor, entity: "ACCOUNTING_ENTRY", action: "CREATE", entityId: movement.id, entityLabel: agencyName, summary: `Cuenta corriente de agencia · ${description}` });
    });
  } catch (error) { return failure(error); }
  return completed("Movimiento registrado.");
}

export async function updateAgencyCollections(agencyName: string, id: string, version: number, _: AccountFormState, data: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  try {
    const pendingWithAgency = pendingCollector(data);
    const collectedHereCents = hundredths(field(data, "here"), "cobro de Araucana");
    const collectedThereCents = hundredths(field(data, "there"), "cobro de la agencia");
    await prisma.$transaction(async tx => {
      const where = { id, agencyName, version, kind: { in: [...serviceKinds] } };
      const before = await tx.agencyMovement.findFirst({ where });
      const stale = "Los cobros cambiaron. Actualizá la ficha para ver los últimos importes.";
      if (!before) throw new AccountInputError(stale);
      checkCollections(before.totalCents, collectedHereCents, collectedThereCents);
      const { count } = await tx.agencyMovement.updateMany({ where, data: { collectedHereCents, collectedThereCents, pendingWithAgency, version: { increment: 1 } } });
      if (!count) throw new AccountInputError(stale);
      await recordAudit(tx, { actor, action: "UPDATE", entity: "ACCOUNTING_ENTRY", entityId: id, entityLabel: agencyName,
        summary: `Cobros de ${before.description}`, changes: {
          pendingWithAgency: { before: before.pendingWithAgency, after: pendingWithAgency },
          collectedHereCents: { before: before.collectedHereCents, after: collectedHereCents },
          collectedThereCents: { before: before.collectedThereCents, after: collectedThereCents }
        } });
    });
  } catch (error) { return failure(error); }
  return completed("Cobros actualizados.");
}
