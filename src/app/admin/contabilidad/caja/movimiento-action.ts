"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentAdminOrRedirect, getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { assertMesAbierto } from "@/lib/accounting/cierre";
import { normalizarImporteDeCobro, parseMoney } from "@/lib/special-trips/data";
import { diffRecords, hasChanges } from "@/lib/audit/diff";
import { recordAudit } from "@/lib/audit/record";
import { bloquearCaja } from "./responsable";
import { rutaCaja } from "./periodo";

function leerMovimiento(form: FormData) {
  const datos = z.object({
    tipo: z.enum(["Ingreso", "Egreso"]),
    currency: z.enum(["ARS", "USD"]), reason: z.string().trim().min(1).max(250)
  }).safeParse(Object.fromEntries(form));
  if (!datos.success) return "Revisá los datos y completá el motivo.";
  const importe = parseMoney(normalizarImporteDeCobro(String(form.get("importe") ?? "")));
  if (!importe) return "Ingresá un importe mayor que cero con hasta dos decimales.";
  const { tipo, currency, reason } = datos.data;
  const amountCents = tipo === "Ingreso" ? importe : -importe;
  return { tipo, data: { amountCents, currency, reason } };
}

const entregaPendiente = "Hay una entrega pendiente. Esperá a que se reciba o se cancele.";

export async function registrarMovimiento(form: FormData) {
  const actor = await getCurrentOfficeUserOrRedirect();
  const datos = leerMovimiento(form);
  if (typeof datos === "string") return datos;
  const alta = z.object({ id: z.uuid(), fecha: z.iso.date() }).safeParse(Object.fromEntries(form));
  if (!alta.success) return "Movimiento inválido.";
  const { id, fecha } = alta.data;
  const { tipo, data: { amountCents, currency, reason } } = datos;
  const error = await prisma.$transaction(async tx => {
    await bloquearCaja(tx);
    const createdAt = new Date();
    if (argentinaDateKey(createdAt) !== fecha) return "Cambió el día. Actualizá la caja.";
    if (await tx.cashHandover.count({ where: { receivedAt: null, cancelledAt: null } })) return entregaPendiente;
    await assertMesAbierto(new Date(fecha), tx);
    if (await tx.cashMovement.findUnique({ where: { id } })) return "Ese movimiento ya se registró.";
    await tx.cashMovement.create({ data: { id, createdAt, amountCents, currency, reason, actorId: actor.id, actorName: actor.name || actor.email } });
    await recordAudit(tx, { actor, entity: "CASH_MOVEMENT", entityId: id, action: "CREATE",
      entityLabel: tipo, summary: tipo + " de efectivo · " + reason,
      changes: { amountCents: { before: null, after: amountCents, currency } } });
    return "";
  });
  revalidatePath(rutaCaja);
  return error;
}

const originalSchema = z.object({
  id: z.uuid(), amountCents: z.int(), currency: z.string(), reason: z.string().max(250)
});

export async function corregirMovimiento(original: z.infer<typeof originalSchema>, accion: "editar" | "borrar", form: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const previo = originalSchema.safeParse(original);
  if (!previo.success || (accion !== "editar" && accion !== "borrar")) return "Movimiento inválido.";
  const { id, amountCents, currency, reason } = previo.data;
  const nuevos = accion === "editar" ? leerMovimiento(form) : null;
  if (typeof nuevos === "string") return nuevos;

  const error = await prisma.$transaction(async tx => {
    await bloquearCaja(tx);
    const actual = await tx.cashMovement.findUnique({ where: { id } });
    if (!actual || actual.amountCents !== amountCents || actual.currency !== currency || actual.reason !== reason)
      return "El movimiento cambió o ya se borró. Actualizá la caja.";
    if (await tx.cashHandover.count({ where: { receivedAt: null, cancelledAt: null } })) return entregaPendiente;
    await assertMesAbierto(new Date(argentinaDateKey(actual.createdAt)), tx);

    const changes = diffRecords(actual, nuevos ? { ...actual, ...nuevos.data } : null);
    if (!hasChanges(changes)) return "";
    if (nuevos) await tx.cashMovement.update({ where: { id }, data: nuevos.data });
    else await tx.cashMovement.delete({ where: { id } });

    const tipo = nuevos?.tipo ?? (actual.amountCents > 0 ? "Ingreso" : "Egreso");
    await recordAudit(tx, {
      actor, entity: "CASH_MOVEMENT", entityId: id, action: nuevos ? "UPDATE" : "DELETE",
      entityLabel: tipo, summary: tipo + " de efectivo · " + (nuevos?.data.reason ?? actual.reason), changes
    });
    return "";
  });
  revalidatePath(rutaCaja);
  return error;
}
