"use server";

import { isAdminRole } from "@/lib/auth/roles";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { assertMesAbierto } from "@/lib/accounting/cierre";
import { normalizarImporteDeCobro, parseMoney } from "@/lib/special-trips/data";
import { recordAudit } from "@/lib/audit/record";
import { bloquearCaja, responsableCaja } from "./responsable";
import { rutaCaja } from "./periodo";

export async function registrarMovimiento(form: FormData) {
  const actor = await getCurrentOfficeUserOrRedirect();
  const datos = z.object({
    id: z.uuid(), fecha: z.iso.date(), tipo: z.enum(["Ingreso", "Egreso"]),
    currency: z.enum(["ARS", "USD"]), reason: z.string().trim().min(1).max(250)
  }).safeParse(Object.fromEntries(form));
  if (!datos.success) return "Revisá los datos y completá el motivo.";
  const importe = parseMoney(normalizarImporteDeCobro(String(form.get("importe") ?? "")));
  if (!importe) return "Ingresá un importe mayor que cero con hasta dos decimales.";
  const { id, fecha, tipo, currency, reason } = datos.data;
  const amountCents = tipo === "Ingreso" ? importe : -importe;
  const error = await prisma.$transaction(async tx => {
    await bloquearCaja(tx);
    const createdAt = new Date();
    if (argentinaDateKey(createdAt) !== fecha) return "Cambió el día. Actualizá la caja.";
    const responsable = await responsableCaja(tx);
    if ((!isAdminRole(actor.role) && responsable.id !== actor.id) || await tx.cashHandover.count({ where: { receivedAt: null, cancelledAt: null } }))
      return "Tomá o recibí la caja antes de registrar movimientos.";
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
