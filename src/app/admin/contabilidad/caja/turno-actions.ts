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
import { efectivoEnCaja, monedasEfectivo, netoEfectivo } from "./efectivo";
import { createDayPeriod } from "@/lib/accounting/period";
import { getAccountingReport } from "@/lib/accounting/service";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { recordAudit } from "@/lib/audit/record";
import type { AuditChanges } from "@/lib/audit/diff";
import { aperturaCaja, bloquearCaja, puedeCerrarCaja, responsableCaja } from "./responsable";
import { rutaCaja } from "./periodo";

const importe = (form: FormData, campo: string) => parseMoney(normalizarImporteDeCobro(String(form.get(campo) ?? "")));

export async function cambiarTurno(_state: string, form: FormData): Promise<string> {
  const user = await getCurrentOfficeUserOrRedirect();
  const id = String(form.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return "Actualizá la caja e intentá otra vez.";
  const accion = form.get("accion");
  const note = String(form.get("nota") ?? "").trim();
  if (note.length > 500) return "La observación admite hasta 500 caracteres.";
  const nombre = user.name || user.email;
  if (accion === "tomar") {
    const error = await prisma.$transaction(async tx => {
      await bloquearCaja(tx);
      if ((await responsableCaja(tx)).nombre) return "La caja ya tiene responsable.";
      if (await tx.cashHandover.count({ where: { receivedAt: null, cancelledAt: null } })) return "Hay una entrega pendiente.";
      await recordAudit(tx, { actor: user, entity: "CASH_HANDOVER", entityId: aperturaCaja,
        action: "CREATE", entityLabel: nombre, changes: { cashResponsible: { before: null, after: nombre } }, summary: `${nombre} tomó la caja al iniciar el turno.` });
      return "";
    });
    revalidatePath(rutaCaja);
    return error;
  }
  if (accion === "entregar") {
    const recipientId = String(form.get("recibe") ?? "");
    if (!recipientId || recipientId === user.id) return "Elegí otra persona de la oficina.";
    const ars = importe(form, "ARS"), usd = importe(form, "USD");
    if (ars === null || usd === null) return "Ingresá los dos importes contados. Si no hay efectivo de una moneda, ingresá 0.";
    const contado = { ARS: ars, USD: usd };
    const jar = await cookies();
    const token = jar.get(SESSION_COOKIE_NAME)?.value;
    if (!token) redirect("/login");
    // Otro operador puede haber registrado efectivo mientras se hacía el recuento.
    const inicio = new Date();
    const periodo = createDayPeriod(argentinaDateKey(inicio));
    const reporte = await getAccountingReport({ period: periodo, cashView: "summary" });
    const { estimado } = await efectivoEnCaja(periodo, await netoEfectivo(reporte));
    const revisar = "El saldo cambió. Actualizá la página y verificá el efectivo antes de cerrar.";
    if (monedasEfectivo.some(m => form.get("estimado" + m) !== String(estimado[m]))) return revisar;
    try {
      const error = await prisma.$transaction(async tx => {
        await bloquearCaja(tx);
        const createdAt = new Date();
        const recibe = await tx.user.findFirst({ where: { id: recipientId, isActive: true, role: { in: ["SECRETARY", "ADMIN", "SUPERADMIN"] } },
          select: { name: true, email: true } });
        if (!recibe) return "La persona elegida ya no tiene acceso a la caja.";
        const anterior = await responsableCaja(tx);
        if (!puedeCerrarCaja(user, anterior.id)) return "Solo la persona responsable o un administrador pueden cerrar el turno.";
        if (form.get("responsableId") !== anterior.id) return "Cambió el responsable de caja. Actualizá la página y revisá el turno.";
        if (await tx.cashHandover.count({ where: { receivedAt: null, cancelledAt: null } }))
          return "Hay una entrega pendiente. Completala antes de cerrar la caja.";
        if (argentinaDateKey(createdAt) !== argentinaDateKey(inicio) ||
            await tx.cashMovement.findFirst({ where: { register: "OFFICE", OR: [{ createdAt: { gte: inicio } }, { correctedAt: { gte: inicio } }] }, select: { id: true } })) return revisar;
        await tx.cashHandover.createMany({ data: monedasEfectivo.map(currency => ({
          id: currency === "ARS" ? id : randomUUID(), closingId: id, createdAt, currency,
          senderId: user.id, senderName: user.name || user.email, recipientId, recipientName: recibe.name || recibe.email,
          sentCents: contado[currency], note
        })) });
        const destinatario = recibe.name || recibe.email;
        const turno = anterior.id === user.id ? "la caja" : `la caja del turno de ${anterior.nombre}`;
        await recordAudit(tx, { actor: user, entity: "CASH_HANDOVER", entityId: id, action: "CREATE",
          entityLabel: `${nombre} → ${destinatario}`, summary: `${nombre} cerró ${turno} y la entregó a ${destinatario}. Recepción pendiente.`,
          changes: { cashResponsible: { before: anterior.nombre ?? nombre, after: destinatario },
            cashARSCents: { before: estimado.ARS, after: ars, currency: "ARS" },
            cashUSDCents: { before: estimado.USD, after: usd, currency: "USD" }, ...(note && { notes: { before: null, after: note } }) }
        });
        await deleteSessionByToken(token, tx);
        return "";
      });
      if (error) return error;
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
  const error = await prisma.$transaction(async tx => {
    await bloquearCaja(tx);
    const entregas = await tx.cashHandover.findMany({ where: { ...pendiente, OR: [{ closingId: id }, { id, closingId: null }] } });
    if (!entregas.length) return "La entrega ya no está pendiente para tu usuario.";
    const recuentos = entregas.map(entrega => ({ entrega, recibido: importe(form, entrega.currency) }));
    if (accion === "recibir") {
      if (recuentos.some(f => f.recibido === null)) return "Ingresá el efectivo contado en cada moneda, incluso si es cero.";
      if (!note && recuentos.some(f => f.recibido !== f.entrega.sentCents)) return "Explicá la diferencia entre el efectivo entregado y el recibido.";
    }
    const ahora = new Date();
    const changes: AuditChanges = {};
    for (const { entrega, recibido } of recuentos) {
      await tx.cashHandover.update({
        where: { id: entrega.id, ...pendiente },
        data: accion === "cancelar" ? { cancelledAt: ahora } : { receivedAt: ahora, receivedCents: recibido, receivingNote: note }
      });
      if (accion === "recibir") changes[`cash${entrega.currency}Cents`] = { before: entrega.sentCents, after: recibido, currency: entrega.currency };
    }
    if (note) changes.notes = { before: null, after: note };
    const { senderName, recipientName } = entregas[0];
    if (accion === "cancelar" && entregas[0].closingId) {
      const restaurado = await responsableCaja(tx);
      changes.cashResponsible = { before: recipientName, after: restaurado.nombre };
    }
    await recordAudit(tx, { actor: user, entity: "CASH_HANDOVER", entityId: id,
      action: accion === "recibir" ? "CONFIRM" : "CANCEL", entityLabel: `${senderName} → ${recipientName}`, changes,
      summary: accion === "recibir" ? `${nombre} confirmó la recepción de la entrega de ${senderName}.`
        : `${nombre} canceló la entrega a ${recipientName}.` });
    return "";
  });
  revalidatePath(rutaCaja);
  return error;
}