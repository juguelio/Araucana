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
import { bloquearCaja, puedeCorregirMovimiento, responsableCaja } from "./responsable";
import { rutaCaja, rutaCajaAdministrativa } from "./periodo";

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
  return guardarMovimiento(form, "OFFICE");
}

export async function registrarMovimientoAdministrativo(form: FormData) {
  return guardarMovimiento(form, "ADMINISTRATION");
}

async function guardarMovimiento(form: FormData, register: "OFFICE" | "ADMINISTRATION") {
  const oficina = register === "OFFICE";
  const actor = oficina ? await getCurrentOfficeUserOrRedirect() : await getCurrentAdminOrRedirect();
  const datos = leerMovimiento(form);
  if (typeof datos === "string") return datos;
  const alta = z.object({ id: z.uuid(), fecha: z.iso.date() }).safeParse(Object.fromEntries(form));
  if (!alta.success) return "Movimiento inválido.";
  const { id, fecha } = alta.data;
  const { tipo, data: { amountCents, currency, reason } } = datos;
  const error = await prisma.$transaction(async tx => {
    if (oficina) await bloquearCaja(tx);
    const createdAt = new Date();
    if (argentinaDateKey(createdAt) !== fecha) return "Cambió el día. Actualizá la caja.";
    if (oficina && await tx.cashHandover.count({ where: { receivedAt: null, cancelledAt: null } })) return entregaPendiente;
    await assertMesAbierto(new Date(fecha), tx);
    const insertado = await tx.cashMovement.createMany({
      data: { id, register, createdAt, amountCents, currency, reason, actorId: actor.id, actorName: actor.name || actor.email },
      skipDuplicates: true
    });
    if (!insertado.count) return "Ese movimiento ya se registró.";
    await recordAudit(tx, { actor, entity: "CASH_MOVEMENT", entityId: id, action: "CREATE",
      entityLabel: tipo, summary: `${tipo} de efectivo${oficina ? "" : " en caja administrativa"} · ${reason}`,
      changes: { amountCents: { before: null, after: amountCents, currency } } });
    return "";
  });
  revalidatePath(oficina ? rutaCaja : rutaCajaAdministrativa);
  if (!oficina && !error) revalidatePath("/admin/contabilidad");
  return error;
}

const originalSchema = z.object({ id: z.uuid(), revision: z.int().nonnegative() });

export async function corregirMovimiento(original: z.infer<typeof originalSchema>, accion: "editar" | "anular", form: FormData) {
  const actor = await getCurrentOfficeUserOrRedirect();
  const previo = originalSchema.safeParse(original);
  if (!previo.success || (accion !== "editar" && accion !== "anular")) return "Movimiento inválido.";
  const motivo = z.string().trim().min(1).max(250).safeParse(form.get("motivoCorreccion"));
  if (!motivo.success) return "Explicá el motivo de la corrección (hasta 250 caracteres).";
  const nuevos = accion === "editar" ? leerMovimiento(form) : null;
  if (typeof nuevos === "string") return nuevos;

  const error = await prisma.$transaction(async tx => {
    await bloquearCaja(tx);
    const { id, revision } = previo.data;
    const actual = await tx.cashMovement.findUnique({ where: { id, register: "OFFICE" } });
    if (!actual || actual.voidedAt || actual.revision !== revision) return "El movimiento cambió o ya se anuló. Actualizá la caja.";
    if (await tx.cashHandover.count({ where: { receivedAt: null, cancelledAt: null } })) return entregaPendiente;
    if (!puedeCorregirMovimiento(actor, actual, await responsableCaja(tx))) return "No podés corregir este movimiento del turno.";
    // El cierre mensual puede insertar una fila que aún no existe; bloquear sólo esa fila no alcanza.
    // SHARE permite otras lecturas pero serializa esta corrección con el alta o actualización del cierre.
    await tx.$executeRaw`LOCK TABLE "AccountingPeriodClose" IN SHARE MODE`;
    await assertMesAbierto(new Date(argentinaDateKey(actual.createdAt)), tx);
    const { amountCents, currency, reason } = actual;
    const antes = { amountCents, currency, reason };
    const ahora = new Date();
    const changes = diffRecords(antes, nuevos ? nuevos.data : { ...antes, voidedAt: ahora });
    if (!hasChanges(changes)) return "No hay cambios para guardar.";
    // Una sola fila vigente. La foto inicial y el autor/fecha de alta no cambian en revisiones posteriores.
    await tx.cashMovement.update({ where: { id }, data: { ...(nuevos ? nuevos.data : { voidedAt: ahora }),
      ...(revision === 0 && { original: antes }), correctedAt: ahora, revision: { increment: 1 } } });
    await recordAudit(tx, { actor, entity: "CASH_MOVEMENT", entityId: id, action: nuevos ? "UPDATE" : "CANCEL",
      entityLabel: nuevos?.tipo ?? (amountCents > 0 ? "Ingreso" : "Egreso"),
      summary: `${nuevos ? "Corrección" : "Anulación"} de efectivo: ${motivo.data}`, changes });
    return "";
  });
  if (!error) revalidatePath(rutaCaja);
  return error;
}
