import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { FeedbackTicketStatus } from "@prisma/client";
import { AdminShell } from "@/components/admin-shell";
import type { AuditChanges } from "@/lib/audit/diff";
import { formatAuditDate } from "@/lib/audit/labels";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import { feedbackContentTypes } from "@/lib/feedback/storage";
import { feedbackPath, feedbackScope, feedbackStatusLabels, feedbackTicketPath } from "@/lib/feedback/tickets";
import { addFeedbackComment, changeFeedbackStatus } from "../actions";
import { FeedbackCommentForm, FeedbackStatusForm } from "../forms";
import "../mejoras.css";

const historyFields = { title: "Título", description: "Descripción", status: "Estado" };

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
  const href = feedbackTicketPath(id);
  const attachmentHref = `${href}/adjuntos`;
  const attachedImages = ticket.attachments.filter((file) => file.contentType === feedbackContentTypes.webp);
  const documents = ticket.attachments.filter((file) => file.contentType !== feedbackContentTypes.webp);

  return (
    <AdminShell role={user.role} title={ticket.title} eyebrow="Ticket de mejora" action={
      <div className="inline-actions">
        <Link className="ghost-button" href={feedbackPath}>Volver a tickets</Link>
        <Link className="button" href={`${href}/editar`}>Editar ticket</Link>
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
          {isAdminRole(user.role) &&
            <FeedbackStatusForm action={changeFeedbackStatus.bind(null, id, ticket.version)} status={ticket.status} />}
        </section>

        <section className="plain-card admin-section feedback-card feedback-comments" aria-labelledby="feedback-comments">
          <h2 id="feedback-comments">Comentarios</h2>
          {ticket.comments.length ? (
            <ol className="feedback-thread">
              {ticket.comments.map((comment) => (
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
              ))}
            </ol>
          ) : <p className="feedback-empty">Todavía no hay comentarios.</p>}
          <FeedbackCommentForm action={addFeedbackComment.bind(null, id)} requestId={randomUUID()} />
        </section>

        <section className="plain-card admin-section feedback-card feedback-history" aria-labelledby="feedback-history">
          <h2 id="feedback-history">Historial</h2>
          <ol className="feedback-thread">
            {history.map((event) => {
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
        </section>
      </div>
    </AdminShell>
  );
}
