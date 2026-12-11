"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { collectionCurrency } from "@/lib/payments/currency";
import { normalizarImporteDeCobro, parseMoney } from "@/lib/special-trips/data";
import { rutaCaja } from "./periodo";

export async function cambiarTurno(_state: string, form: FormData): Promise<string> {
  const user = await getCurrentReservationsUserOrRedirect();
  const id = String(form.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return "Actualizá la caja e intentá otra vez.";
  const accion = form.get("accion");
  const note = String(form.get("nota") ?? "").trim();
  if (note.length > 500) return "La observación admite hasta 500 caracteres.";
  const monto = parseMoney(normalizarImporteDeCobro(String(form.get("monto") ?? "")));
  if (accion !== "cancelar" && monto === null) return "Ingresá el efectivo contado, incluso si es cero.";
  if (accion === "entregar" && monto !== null) {
    const moneda = collectionCurrency.safeParse(form.get("moneda"));
    const recipientId = String(form.get("recibe") ?? "");
    if (!moneda.success || !recipientId || recipientId === user.id) return "Elegí la moneda y otra persona de la oficina.";
    const recibe = await prisma.user.findFirst({
      where: { id: recipientId, isActive: true, role: { in: ["SECRETARY", "ADMIN", "SUPERADMIN"] } },
      select: { id: true, name: true, email: true }
    });
    if (!recibe) return "La persona elegida ya no tiene acceso a la caja.";
    try {
      await prisma.cashHandover.create({ data: {
        id, senderId: user.id, senderName: user.name || user.email, recipientId, recipientName: recibe.name || recibe.email,
        currency: moneda.data, sentCents: monto, note
      } });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      return "La entrega ya fue registrada o hay una pendiente en esa moneda. Revisá el estado de caja.";
    }
  } else if (accion === "recibir" && monto !== null) {
    const entrega = await prisma.cashHandover.findFirst({ where: { id, recipientId: user.id, receivedAt: null, cancelledAt: null } });
    if (!entrega) return "Esta entrega ya no está pendiente para tu usuario.";
    if (entrega.sentCents !== monto && !note) return "Explicá la diferencia entre el efectivo entregado y el recibido.";
    const result = await prisma.cashHandover.updateMany({
      where: { id, recipientId: user.id, receivedAt: null, cancelledAt: null },
      data: { receivedAt: new Date(), receivedCents: monto, receivingNote: note }
    });
    if (!result.count) return "La entrega cambió. Revisá el estado de caja.";
  } else if (accion === "cancelar") {
    const result = await prisma.cashHandover.updateMany({
      where: { id, senderId: user.id, receivedAt: null, cancelledAt: null }, data: { cancelledAt: new Date() }
    });
    if (!result.count) return "Sólo quien entregó puede cancelar una entrega pendiente.";
  } else return "Acción de turno inválida.";
  revalidatePath(rutaCaja);
  return "";
}
