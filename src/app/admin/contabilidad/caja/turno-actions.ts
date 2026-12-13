"use server";

import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { clearSessionCookies } from "@/lib/auth/cookie";
import { deleteSessionByToken } from "@/lib/auth/service";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { closeTravelerSession } from "@/lib/traveler/session";
import { prisma } from "@/lib/db/prisma";
import { normalizarImporteDeCobro, parseMoney } from "@/lib/special-trips/data";
import { monedasEfectivo } from "./efectivo";
import { rutaCaja } from "./periodo";

const importe = (form: FormData, campo: string) => parseMoney(normalizarImporteDeCobro(String(form.get(campo) ?? "")));

export async function cambiarTurno(_state: string, form: FormData): Promise<string> {
  const user = await getCurrentOfficeUserOrRedirect();
  const id = String(form.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return "Actualizá la caja e intentá otra vez.";
  const accion = form.get("accion");
  const note = String(form.get("nota") ?? "").trim();
  if (note.length > 500) return "La observación admite hasta 500 caracteres.";
  if (accion === "entregar") {
    const recipientId = String(form.get("recibe") ?? "");
    if (!recipientId || recipientId === user.id) return "Elegí otra persona de la oficina.";
    const ars = importe(form, "ARS"), usd = importe(form, "USD");
    if (ars === null || usd === null) return "Ingresá los dos importes contados. Si no hay efectivo de una moneda, ingresá 0.";
    const contado = { ARS: ars, USD: usd };
    const createdAt = new Date();
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE_NAME)?.value;
    if (!token) redirect("/login");
    try {
      const ok = await prisma.$transaction(async tx => {
        const recibe = await tx.user.findFirst({ where: { id: recipientId, isActive: true, role: { in: ["SECRETARY", "ADMIN", "SUPERADMIN"] } },
          select: { name: true, email: true } });
        if (!recibe) return false;
        await tx.cashHandover.createMany({ data: monedasEfectivo.map(currency => ({
          id: currency === "ARS" ? id : randomUUID(), closingId: id, createdAt, currency,
          senderId: user.id, senderName: user.name || user.email, recipientId, recipientName: recibe.name || recibe.email,
          sentCents: contado[currency], note
        })) });
        await deleteSessionByToken(token, tx);
        return true;
      });
      if (!ok) return "La persona elegida ya no tiene acceso a la caja.";
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      return "Ya hay una entrega registrada. Revisá las entregas pendientes antes de cerrar la caja.";
    }
    clearSessionCookies(jar);
    await closeTravelerSession();
    revalidatePath(rutaCaja);
    redirect("/login");
  }
  if (accion !== "recibir" && accion !== "cancelar") return "Acción de turno inválida.";
  const titular = accion === "recibir" ? { recipientId: user.id } : { senderId: user.id };
  const pendiente = { ...titular, receivedAt: null, cancelledAt: null };
  const entregas = await prisma.cashHandover.findMany({ where: { ...pendiente, OR: [{ closingId: id }, { id, closingId: null }] } });
  if (!entregas.length) return "La entrega ya no está pendiente para tu usuario.";
  const cambios = [];
  const ahora = new Date();
  for (const entrega of entregas) {
    const recibido = importe(form, entrega.currency);
    if (accion === "recibir" && recibido === null) return "Ingresá el efectivo contado en cada moneda, incluso si es cero.";
    if (accion === "recibir" && recibido !== entrega.sentCents && !note) return "Explicá la diferencia entre el efectivo entregado y el recibido.";
    cambios.push(prisma.cashHandover.update({
      where: { id: entrega.id, ...pendiente },
      data: accion === "cancelar" ? { cancelledAt: ahora } : { receivedAt: ahora, receivedCents: recibido, receivingNote: note }
    }));
  }
  try {
    await prisma.$transaction(cambios);
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2025") throw error;
    return "La entrega cambió. Revisá el estado de caja.";
  }
  revalidatePath(rutaCaja);
  return "";
}
