import type { BankTransaction, Prisma } from "@prisma/client";
import { diffRecords } from "@/lib/audit/diff";
import { recordAudit, type AuditActor } from "@/lib/audit/record";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";

// ENTRY es un egreso creado desde Banco. ENTRY_LINK es un egreso anterior que puede desvincularse.
export const EGRESO_VINCULADO = "ENTRY_LINK";
const tiposDeEgreso = ["ENTRY", EGRESO_VINCULADO];
const detalle = {
  id: true, category: true, occurredAt: true, amountCents: true, currency: true, vendor: true,
  notes: true, method: true, voidedAt: true, user: { select: { name: true } }, vehicle: { select: { name: true } }
} satisfies Prisma.AccountingEntrySelect;

export type EgresoBancario = Prisma.AccountingEntryGetPayload<{ select: typeof detalle }>;
type Movimiento = Pick<BankTransaction, "id" | "status" | "amountCents" | "currency" | "postedAt" | "matchedKind" | "matchedId">;

export async function egresosDeLaBandeja(movimientos: Movimiento[]) {
  const pendientes = movimientos.filter(m => m.status === "NEW" && m.amountCents < 0);
  const ids = movimientos.flatMap(m => m.matchedKind === EGRESO_VINCULADO && m.matchedId ? [m.matchedId] : []);
  const importes = new Map<string, Set<number>>();
  for (const m of pendientes) {
    const montos = importes.get(m.currency) ?? new Set<number>();
    montos.add(-m.amountCents);
    importes.set(m.currency, montos);
  }
  const filtros: Prisma.AccountingEntryWhereInput[] = Array.from(importes, ([currency, montos]) => ({
    currency, amountCents: { in: [...montos] }, voidedAt: null
  }));
  if (ids.length) filtros.push({ id: { in: ids } });
  const egresos = filtros.length ? await prisma.accountingEntry.findMany({ where: { OR: filtros }, select: detalle }) : [];
  const vinculados = new Map(egresos.map(e => [e.id, e]));
  const usados = pendientes.length && egresos.length ? await prisma.bankTransaction.findMany({
    where: { status: "MATCHED", matchedKind: { in: tiposDeEgreso }, matchedId: { in: egresos.map(e => e.id) } },
    select: { matchedId: true }
  }) : [];
  const ocupados = new Set(usados.map(m => m.matchedId));
  const libres = egresos.filter(e => !e.voidedAt && !ocupados.has(e.id));
  const opciones = new Map<string, EgresoBancario[]>();
  for (const m of pendientes) {
    const dia = Date.parse(argentinaDateKey(m.postedAt));
    const distancia = (e: EgresoBancario) => Math.abs(Date.parse(e.occurredAt.toISOString().slice(0, 10)) - dia);
    opciones.set(m.id, libres.filter(e => e.currency === m.currency && e.amountCents === -m.amountCents)
      .sort((a, b) => distancia(a) - distancia(b) || a.id.localeCompare(b.id)));
  }
  return { opciones, vinculados };
}

export async function vincularEgreso(input: { transactionId: string; entryId: string; actor: AuditActor }) {
  return prisma.$transaction(async tx => {
    // Serializa dos débitos que intentan usar el mismo asiento. El segundo ve el vínculo confirmado.
    await tx.$queryRaw`SELECT id FROM "AccountingEntry" WHERE id = ${input.entryId} FOR UPDATE`;
    const egreso = await tx.accountingEntry.findUnique({ where: { id: input.entryId } });
    if (!egreso || egreso.voidedAt) throw new Error("El egreso ya no está disponible.");
    const movimiento = await tx.bankTransaction.findUnique({ where: { id: input.transactionId } });
    if (!movimiento || movimiento.status !== "NEW") throw new Error("El movimiento ya no está pendiente.");
    if (movimiento.amountCents >= 0 || -movimiento.amountCents !== egreso.amountCents || movimiento.currency !== egreso.currency) {
      throw new Error("Elegí un egreso con el mismo importe y moneda que el débito.");
    }
    const usado = await tx.bankTransaction.findFirst({
      where: { status: "MATCHED", matchedKind: { in: tiposDeEgreso }, matchedId: egreso.id }, select: { id: true }
    });
    if (usado) throw new Error("Ese egreso ya está conciliado con otro movimiento.");

    const cambio = await tx.bankTransaction.updateMany({
      where: { id: movimiento.id, status: "NEW" },
      data: { status: "MATCHED", matchedKind: EGRESO_VINCULADO, matchedId: egreso.id, matchedAt: new Date(),
        matchedBy: input.actor.name?.trim() || input.actor.email || null }
    });
    if (cambio.count !== 1) throw new Error("El movimiento ya no está pendiente.");
    await recordAudit(tx, {
      actor: input.actor, action: "UPDATE", entity: "BANK_TRANSACTION", entityId: movimiento.id,
      entityLabel: movimiento.description, summary: "Débito vinculado a un egreso existente.",
      changes: diffRecords({ matchedId: null }, { matchedId: egreso.id })
    });
  }, { isolationLevel: "ReadCommitted" });
}
