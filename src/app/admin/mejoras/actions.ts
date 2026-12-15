"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";

import { z } from "zod";
import { errorState, fieldErrorsFromZodError, successState, type AdminFormState } from "@/app/admin/form-state";
import { diffRecords, hasChanges } from "@/lib/audit/diff";
import { recordAudit } from "@/lib/audit/record";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import type { AppUser } from "@/lib/auth/service";
import { prisma } from "@/lib/db/prisma";
import { prepareFeedbackAttachments } from "@/lib/feedback/attachments";
import { prepareFeedbackImages } from "@/lib/feedback/images";
import {
  FeedbackFileError, removeFeedbackFiles, storeFeedbackFiles, type StoredFeedbackFile
} from "@/lib/feedback/storage";
import {
  feedbackAuthorName, feedbackLinksLimit, feedbackPath, feedbackScope, permissions, categories, priorities, reminder, feedbackTextLimit,
  feedbackTicketPath, feedbackTitleLimit, normalizeFeedbackSourcePath
} from "@/lib/feedback/tickets";

const ticketFields = z.object({
  title: z.string().trim().min(1, "Escribí un título.").max(feedbackTitleLimit),
  description: z.string().trim().min(1, "Contanos qué necesitás.").max(feedbackTextLimit)
});
const requestId = z.uuid();

type TicketEdit = z.infer<typeof ticketFields>;

function readTicketFields(form: FormData) {
  return ticketFields.safeParse({ title: form.get("title"), description: form.get("description") });
}

function refreshTicket(id: string) {
  revalidatePath(feedbackPath);
  revalidatePath(feedbackTicketPath(id));
}

function selectedFiles(form: FormData, field: string) {
  // El campo multipart vacío puede llegar como un File sin contenido.
  return form.getAll(field).filter((value): value is File => value instanceof File && value.size > 0);
}

export async function createFeedbackTicket(_previous: AdminFormState, form: FormData) {
  const user = await getCurrentOfficeUserOrRedirect();
  const id = requestId.safeParse(form.get("requestId"));
  if (!id.success) return errorState("Volvé a abrir el formulario para crear el ticket.");
  const fields = readTicketFields(form);
  if (!fields.success) return errorState("Revisá los datos del ticket.", fieldErrorsFromZodError(fields.error));
  const category = z.enum(categories).safeParse(form.get("category") ?? "Mejora");
  if (!category.success) return errorState("Elegí un tipo válido.");
  const rawSource = form.get("sourcePath");
  const sourcePath = typeof rawSource === "string" ? normalizeFeedbackSourcePath(rawSource) : null;
  if (rawSource !== null && !sourcePath) return errorState("No pudimos reconocer la página de origen. Volvé a abrir el formulario.");

  const findSavedTicket = () => prisma.feedbackTicket.findFirst({
    where: { id: id.data, authorId: user.id }, select: { attachments: { select: { storageKey: true } } }
  });
  let attachments: StoredFeedbackFile[] = [];
  let savingTicket = false;
  try {
    if (!(await findSavedTicket())) {
      attachments = await storeFeedbackFiles(await prepareFeedbackAttachments(selectedFiles(form, "attachments")));
      savingTicket = true;
      await prisma.$transaction(async (tx) => {
        const ticket = await tx.feedbackTicket.create({
          data: {
            id: id.data, authorId: user.id, authorName: feedbackAuthorName(user), ...fields.data, sourcePath, category: category.data,
            module: sourcePath?.match(/^\/admin\/([a-z0-9-]+)/)?.[1] ?? "General",
            attachments: { create: attachments }, notices: { create: {} }
          }
        });
        await recordAudit(tx, {
          actor: user, action: "CREATE", entity: "FEEDBACK_TICKET", entityId: ticket.id, entityLabel: ticket.title,
          summary: "Creó el ticket.", changes: diffRecords(null, { ...fields.data, status: ticket.status })
        });
      });
    }
  } catch (error) {
    // Antes de limpiar una subida, verificá si el ticket se confirmó pese a un error de conexión.
    const existing = savingTicket ? await findSavedTicket().catch(() => undefined) : null;
    if (existing !== undefined) await removeFeedbackFiles(attachments, existing?.attachments);
    if (!existing) {
      if (error instanceof FeedbackFileError) return errorState("Revisá los archivos adjuntos.", { attachments: error.message });
      console.error("No se pudo crear el ticket de mejora", error);
      return errorState("No pudimos crear el ticket. Volvé a intentar.");
    }
  }

  refreshTicket(id.data);
  redirect(feedbackTicketPath(id.data));
}

async function saveTicketChanges(user: AppUser, id: string, version: number, change: TicketEdit) {
  const where = { id, ...feedbackScope(user) };
  const result = await prisma.$transaction(async (tx) => {
    const ticket = await tx.feedbackTicket.findFirst({
      where, select: { title: true, description: true, status: true, version: true, authorId: true, developerId: true }
    });
    if (!ticket || !permissions(ticket, user).edit) return "missing";
    const after = { ...ticket, ...change };
    const changes = diffRecords(ticket, after);
    if (!hasChanges(changes)) return "saved";
    if (ticket.version !== version) return "conflict";

    const saved = await tx.feedbackTicket.updateMany({
      where: { ...where, version }, data: { ...change, version: { increment: 1 } }
    });
    if (!saved.count) return "conflict";
    await recordAudit(tx, {
      actor: user, action: "UPDATE", entity: "FEEDBACK_TICKET", entityId: id, entityLabel: after.title,
      summary: "Editó el ticket.", changes
    });
    return "saved";
  }).catch((error: unknown) => {
    console.error("No se pudo actualizar el ticket de mejora", error);
    return "failed";
  });
  if (result === "missing") notFound();
  if (result === "conflict") return errorState("El ticket cambió desde que lo abriste. Recargá la página y revisá los cambios antes de guardar.");
  if (result === "failed") return errorState("No pudimos guardar los cambios. Volvé a intentar.");
  refreshTicket(id);
  return successState("Cambios guardados.");
}

export async function editFeedbackTicket(id: string, version: number, _previous: AdminFormState, form: FormData) {
  const user = await getCurrentOfficeUserOrRedirect();
  const fields = readTicketFields(form);
  if (!fields.success) return errorState("Revisá los datos del ticket.", fieldErrorsFromZodError(fields.error));
  const state = await saveTicketChanges(user, id, version, fields.data);
  if (state.status === "error") return state;
  redirect(feedbackTicketPath(id));
}

export async function changeFeedbackStatus(id: string, version: number, _previous: AdminFormState, form: FormData) {
  const user = await getCurrentOfficeUserOrRedirect();
  const intent = form.get("intent");
  const note = z.string().trim().max(feedbackTextLimit).safeParse(form.get("note") ?? "");
  const needsNote = intent === "resolve" || intent === "reopen" || intent === "dismiss";
  if (!note.success || (needsNote && !note.data)) return errorState("Explicá el cambio en hasta 5.000 caracteres.");
  const where = { id, version, ...feedbackScope(user) };
  const ticket = await prisma.feedbackTicket.findFirst({ where });
  const conflict = "El ticket cambió o ya no está disponible. Recargá la página.";
  if (!ticket) return errorState(conflict);
  const can = permissions(ticket, user);
  const change: Partial<Pick<typeof ticket, "status" | "developerId" | "developerName" | "priority" | "stateSince">> = {};
  const notices: { recipientId: string | null; feedbackEvent: string; createdAt?: Date }[] = [];
  function notify(recipientId: string | null, feedbackEvent: string) {
    if (recipientId !== user.id) notices.push({ recipientId, feedbackEvent });
  }
  let summary: string;
  if (intent === "assign" && can.assign) {
    const target = form.get("developerId") || user.id;
    if (typeof target !== "string" || target === ticket.developerId) return errorState("Elegí otro responsable.");
    const developer = await prisma.user.findFirst({
      where: { id: target, role: { in: ["ADMIN", "SUPERADMIN"] }, isActive: true },
      select: { id: true, name: true, email: true }
    });
    if (!developer) return errorState("Elegí un administrador activo.");
    change.developerId = developer.id;
    change.developerName = feedbackAuthorName(developer);
    change.status = "IN_REVIEW";
    summary = "Asignó el ticket a " + change.developerName + ".";
    notify(target, "Te asignaron un ticket");
    if (ticket.authorId !== target) notify(ticket.authorId, change.developerName + " se encarga de tu ticket");
  } else if (intent === "priority" && can.prioritize) {
    const priority = z.enum(priorities).safeParse(form.get("priority"));
    if (!priority.success) return errorState("Elegí una prioridad válida.");
    if (priority.data === ticket.priority) return successState("Prioridad actualizada.");
    change.priority = priority.data;
    summary = "Cambió la prioridad a " + priority.data + ".";
  } else if (intent === "resolve" && can.resolve) {
    change.status = "VALIDATION";
    summary = "Envió la solución a " + ticket.authorName + " para validar.";
    notify(ticket.authorId, "Tenés una solución para validar");
    notices.push({ recipientId: ticket.authorId, feedbackEvent: reminder, createdAt: new Date(Date.now() + 48 * 3600000) });
  } else if (intent === "approve" && can.validate) {
    change.status = "APPROVED";
    summary = "Aprobó la solución y cerró el ticket.";
    notify(ticket.developerId, "Aprobaron tu solución");
  } else if (intent === "reopen" && can.validate) {
    change.status = "REOPENED";
    summary = "Solicitó cambios y reabrió el ticket.";
    notify(ticket.developerId, "Te solicitaron cambios");
  } else if (intent === "dismiss" && can.dismiss) {
    change.status = "DISMISSED";
    summary = "Descartó el ticket.";
    notify(ticket.authorId, "Descartaron tu ticket");
    if (ticket.developerId && ticket.developerId !== ticket.authorId) notify(ticket.developerId, "Ticket descartado");
  } else return errorState("No podés realizar esa acción en este ticket.");

  if (change.status) change.stateSince = new Date();
  const commentId = crypto.randomUUID();
  let images: StoredFeedbackFile[] = [];
  try {
    if (needsNote) images = await storeFeedbackFiles(await prepareFeedbackImages(selectedFiles(form, "images")));
    const saved = await prisma.$transaction(async tx => {
      const result = await tx.feedbackTicket.updateMany({ where, data: { ...change, version: { increment: 1 } } });
      if (!result.count) return false;
      if (ticket.status === "VALIDATION") {
        await tx.bookingNotice.deleteMany({ where: { feedbackTicketId: id, feedbackEvent: reminder, createdAt: { gt: new Date() } } });
      }
      if (notices.length) await tx.bookingNotice.createMany({ data: notices.map(n => ({ ...n, feedbackTicketId: id })) });
      await recordAudit(tx, {
        actor: user, action: "UPDATE", entity: "FEEDBACK_TICKET", entityId: id, entityLabel: ticket.title,
        summary, changes: diffRecords(ticket, { ...ticket, ...change })
      });
      if (needsNote) await tx.feedbackComment.create({ data: {
        id: commentId, ticketId: id, authorId: user.id, authorName: feedbackAuthorName(user),
        body: (intent === "resolve" ? "Solución: " : intent === "dismiss" ? "Motivo: " : "Cambios solicitados: ") + note.data,
        links: [], images: { create: images.map(({ storageKey, fileName }) => ({ storageKey, fileName })) }
      } });
      return true;
    });
    if (!saved) {
      await removeFeedbackFiles(images);
      return errorState(conflict);
    }
  } catch (error) {
    const existing = await prisma.feedbackComment.findUnique({ where: { id: commentId } }).catch(() => undefined);
    if (existing === null) await removeFeedbackFiles(images);
    if (!existing) {
      if (error instanceof FeedbackFileError) return errorState(error.message);
      console.error("Error al cambiar el ticket", error);
      return errorState("No pudimos confirmar el cambio. Recargá la página.");
    }
  }
  refreshTicket(id);
  return successState("Cambios guardados.");
}

function parseLinks(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.length > 10240) return null;
  const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > feedbackLinksLimit) return null;
  const urls = new Set<string>();
  for (const line of lines) {
    if (!URL.canParse(line)) return null;
    const url = new URL(line);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    urls.add(url.href);
  }
  return [...urls];
}

export async function addFeedbackComment(id: string, _previous: AdminFormState, form: FormData) {
  const user = await getCurrentOfficeUserOrRedirect();
  const where = { id, ...feedbackScope(user) };
  const ticket = await prisma.feedbackTicket.findFirst({ where, select: { id: true } });
  if (!ticket) notFound();

  const commentId = requestId.safeParse(form.get("requestId"));
  if (!commentId.success) return errorState("Volvé a abrir el ticket para comentar.");
  const body = z.string().trim().max(feedbackTextLimit).safeParse(form.get("body"));
  if (!body.success) return errorState("Revisá el comentario.", { body: "Escribí hasta 5.000 caracteres." });
  const links = parseLinks(form.get("links"));
  if (!links) return errorState("Revisá los enlaces.", { links: "Agregá hasta 5 enlaces completos (http:// o https://), uno por línea." });
  const files = selectedFiles(form, "images");
  if (!body.data && !links.length && !files.length) return errorState("Escribí un comentario o agregá un enlace o una imagen.");

  const findSavedComment = () => prisma.feedbackComment.findFirst({
    where: { id: commentId.data, ticketId: id, authorId: user.id },
    select: { images: { select: { storageKey: true } } }
  });
  let storedImages: StoredFeedbackFile[] = [];
  let savingComment = false;
  try {
    if (!(await findSavedComment())) {
      storedImages = await storeFeedbackFiles(await prepareFeedbackImages(files));
      savingComment = true;
      const saved = await prisma.$transaction(async (tx) => {
        const updated = await tx.feedbackTicket.updateMany({ where, data: { updatedAt: new Date() } });
        if (!updated.count) return false;
        await tx.feedbackComment.create({
          data: {
            id: commentId.data, ticketId: id, authorId: user.id, authorName: feedbackAuthorName(user),
            body: body.data, links,
            images: { create: storedImages.map(({ storageKey, fileName }) => ({ storageKey, fileName })) }
          }
        });
        const current = await tx.feedbackTicket.findUniqueOrThrow({ where: { id } });
        const recipients = new Set([current.authorId, current.developerId]);
        recipients.delete(user.id);
        if (recipients.size) await tx.bookingNotice.createMany({
          data: [...recipients].map(recipientId => ({
            recipientId, feedbackTicketId: id, feedbackEvent: feedbackAuthorName(user) + " comentó el ticket"
          }))
        });
        return true;
      });
      if (!saved) {
        await removeFeedbackFiles(storedImages);
        return errorState("El ticket ya no está disponible.");
      }
    }
  } catch (error) {
    // El intento puede haberse confirmado antes de perder la conexión. Conservá sus imágenes
    // hasta comprobar si quedaron referenciadas.
    const existing = savingComment ? await findSavedComment().catch(() => undefined) : null;
    if (existing !== undefined) await removeFeedbackFiles(storedImages, existing?.images);
    if (!existing) {
      if (error instanceof FeedbackFileError) return errorState(error.message);
      console.error("No se pudo publicar el comentario del ticket de mejora", error);
      return errorState("No pudimos publicar el comentario. Volvé a intentar.");
    }
  }
  refreshTicket(id);
  return successState("Comentario publicado.");
}
