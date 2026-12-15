import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { FeedbackTicketStatus } from "@prisma/client";
import { AdminShell } from "@/components/admin-shell";
import type { AuditChanges } from "@/lib/audit/diff";
import { formatAuditDate } from "@/lib/audit/labels";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";

import { prisma } from "@/lib/db/prisma";
import { feedbackContentTypes } from "@/lib/feedback/storage";
import { permissions, priorities, responsible, ticketNumber, feedbackPath, feedbackScope, feedbackStatusLabels, feedbackTicketPath } from "@/lib/feedback/tickets";
import { addFeedbackComment, changeFeedbackStatus } from "../actions";
import { FeedbackCommentForm, TicketActionForm } from "../forms";
import "../mejoras.css";

const historyFields = { developerName: "Responsable de desarrollo", priority: "Prioridad", title: "Título", description: "Descripción", status: "Estado" };

function historyValue(field: string, value: unknown) {
  if (typeof value !== "string") return "—";
  return field === "status" ? feedbackStatusLabels[value as FeedbackTicketStatus] ?? value : value;
}

function TicketTime({ date }: { date: Date }) {
  return <time dateTime={date.toISOString()}>{formatAuditDate(date)}</time>;
}

function FeedbackImages({ images, baseHref }: { images: { id: string; fileName: string }[]; baseHref: string }) {
  if (!images.length) return null;
  return (
    <ul className="feedback-images">
      {images.map((image) => {
        const imageHref = `${baseHref}/${image.id}`;
        return (
          <li key={image.id}>
            <a href={imageHref} target="_blank" rel="noopener noreferrer">
              <img src={imageHref} alt={image.fileName} loading="lazy" />
              <span>{image.fileName}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export default async function FeedbackTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentOfficeUserOrRedirect();
  const { id } = await params;
  const ticket = await prisma.feedbackTicket.findFirst({
    where: { id, ...feedbackScope(user) },
    select: {
      number: true, priority: true, module: true, category: true, authorId: true, developerId: true, developerName: true,
      title: true, description: true, sourcePath: true, status: true, version: true, authorName: true, createdAt: true,
      attachments: { orderBy: { id: "asc" }, select: { id: true, fileName: true, contentType: true } },
      comments: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true, authorName: true, body: true, links: true, createdAt: true,
          images: { orderBy: { id: "asc" }, select: { id: true, fileName: true } }
        }
      }
    }
  });
  if (!ticket) notFound();

  const history = await prisma.auditLog.findMany({
    where: { entity: "FEEDBACK_TICKET", entityId: id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, createdAt: true, actorName: true, actorEmail: true, summary: true, changes: true }
  });
  const can = permissions(ticket, user);
  const action = changeFeedbackStatus.bind(null, id, ticket.version);
  const admins = can.assign ? await prisma.user.findMany({
    where: { role: { in: ["SUPERADMIN", "ADMIN"] }, isActive: true, id: { notIn: [user.id, ...(ticket.developerId ? [ticket.developerId] : [])] } },
    select: { id: true, name: true, email: true }, orderBy: { name: "asc" }
  }) : [];
  const activity = [...history, ...ticket.comments].sort((a,b) => b.createdAt.getTime() - a.createdAt.getTime());
  const href = feedbackTicketPath(id);
  const attachmentHref = `${href}/adjuntos`;
  const attachedImages = ticket.attachments.filter((file) => file.contentType === feedbackContentTypes.webp);
  const documents = ticket.attachments.filter((file) => file.contentType !== feedbackContentTypes.webp);

  return (
    <AdminShell role={user.role} title={ticket.title} eyebrow={ticketNumber(ticket.number) + " · " + ticket.module + " · " + ticket.category} action={
      <div className="inline-actions">
        <Link className="ghost-button" href={feedbackPath}>Volver a tickets</Link>
        {can.edit && <Link className="button" href={`${href}/editar`}>Editar ticket</Link>}
      </div>
    }>
      <div className="feedback-detail">
        <section className="plain-card admin-section feedback-card feedback-description" aria-labelledby="feedback-description">
          <h2 id="feedback-description">Descripción</h2>
          <p className="feedback-meta"><span>{ticket.authorName}</span><TicketTime date={ticket.createdAt} /></p>
          {ticket.sourcePath && (
            <dl className="feedback-origin">
              <dt>Página de origen</dt>
              <dd><Link href={ticket.sourcePath} prefetch={false}>{ticket.sourcePath}</Link></dd>
            </dl>
          )}
          <p className="feedback-text">{ticket.description}</p>
          {ticket.attachments.length > 0 && (
            <div className="feedback-attachments">
              <h3>Archivos adjuntos</h3>
              <FeedbackImages images={attachedImages} baseHref={attachmentHref} />
              {documents.length > 0 && (
                <ul className="feedback-links">
                  {documents.map((file) => (
                    <li key={file.id}>
                      <a href={`${attachmentHref}/${file.id}`} download={file.fileName}>{file.fileName}</a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <section className="plain-card admin-section feedback-card feedback-review" aria-labelledby="feedback-review">
          <h2 id="feedback-review">Estado</h2>
          <span className="feedback-status" data-status={ticket.status}>{feedbackStatusLabels[ticket.status]}</span>
          <p className="feedback-meta">Prioridad {ticket.priority.toLowerCase()}</p>
          <p><strong>{responsible(ticket)}</strong></p>
          <div className="feedback-controls" key={ticket.version}>
            {can.validate && <>
              <p className="feedback-callout">{ticket.developerName} envió una solución. Revisá la <a href="#feedback-comments"><u>actividad</u></a> y probá el cambio.</p>
              <TicketActionForm action={action} intent="approve" label="Aprobar y cerrar" />
              <TicketActionForm action={action} intent="reopen" label="Solicitar cambios" prompt="¿Qué falta corregir?" secondary />
            </>}
            {can.resolve && <TicketActionForm action={action} intent="resolve" label="Marcar como resuelto" prompt="¿Qué solucionaste y cómo se puede probar?" />}
            {can.assign && ticket.developerId !== user.id && <TicketActionForm action={action} intent="assign" label="Asignarme" />}
            {can.assign && <details>
              <summary>Gestionar ticket</summary>
              {admins.length > 0 && <TicketActionForm action={action} intent="assign" label="Asignar" secondary>
                <label>Otro responsable<select name="developerId" required defaultValue="">
                  <option value="" disabled>Elegí una persona</option>
                  {admins.map(a => <option key={a.id} value={a.id}>{a.name || a.email}</option>)}
                </select></label>
              </TicketActionForm>}
              <TicketActionForm action={action} intent="priority" label="Guardar prioridad" secondary>
                <label>Prioridad<select name="priority" defaultValue={ticket.priority}>
                  {priorities.map(p => <option key={p}>{p}</option>)}
                </select></label>
              </TicketActionForm>
              <TicketActionForm action={action} intent="dismiss" label="Descartar" prompt="¿Por qué se descarta?" secondary />
            </details>}
          </div>
        </section>

        <section className="plain-card admin-section feedback-card feedback-comments" aria-labelledby="feedback-comments">
          <h2 id="feedback-comments">Actividad e historial</h2>
          <ol className="feedback-thread">
            {activity.map(event => {
              if ("body" in event) {
                const comment = event;
                return (
                <li key={comment.id}>
                  <div className="feedback-meta">
                    <strong>{comment.authorName}</strong>
                    <TicketTime date={comment.createdAt} />
                  </div>
                  {comment.body && <p className="feedback-text">{comment.body}</p>}
                  {comment.links.length > 0 && (
                    <ul className="feedback-links">
                      {comment.links.map((link) => (
                        <li key={link}><a href={link} target="_blank" rel="noopener noreferrer">{link}</a></li>
                      ))}
                    </ul>
                  )}
                  <FeedbackImages images={comment.images} baseHref={`${href}/imagenes`} />
                </li>
                );
              }
              const changes = event.changes as AuditChanges | null;
              return (
                <li key={event.id}>
                  <strong>{event.summary}</strong>
                  <div className="feedback-meta">
                    <span>{event.actorName || event.actorEmail || "Sistema"}</span>
                    <TicketTime date={event.createdAt} />
                  </div>
                  {changes && (
                    <details>
                      <summary>Ver cambios</summary>
                      <dl className="feedback-changes">
                        {Object.entries(historyFields).map(([key, label]) => {
                          const change = changes[key];
                          if (!change) return null;
                          return (
                            <div key={key}>
                              <dt>{label}</dt>
                              {change.before !== null && (
                                <dd><span className="sr-only">Antes </span><del>{historyValue(key, change.before)}</del></dd>
                              )}
                              <dd><span className="sr-only">Después </span><span>{historyValue(key, change.after)}</span></dd>
                            </div>
                          );
                        })}
                      </dl>
                    </details>
                  )}
                </li>
              );
            })}
          </ol>
          <FeedbackCommentForm action={addFeedbackComment.bind(null, id)} requestId={randomUUID()} />
        </section>
      </div>
    </AdminShell>
  );
}
