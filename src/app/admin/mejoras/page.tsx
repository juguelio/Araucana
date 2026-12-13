import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { Paginador } from "@/components/admin-list/paginador";
import { hrefDePagina, leerPagina } from "@/lib/admin/list-order";
import { formatAuditDate } from "@/lib/audit/labels";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import { feedbackPath, feedbackScope, feedbackStatusLabels, feedbackTicketPath } from "@/lib/feedback/tickets";
import "./mejoras.css";

const pageSize = 20;

export default async function FeedbackTicketsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const user = await getCurrentOfficeUserOrRedirect();
  const query = await searchParams;
  const where = feedbackScope(user);
  const total = await prisma.feedbackTicket.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(leerPagina(query.page), totalPages);
  const skip = (page - 1) * pageSize;
  const tickets = await prisma.feedbackTicket.findMany({
    where, skip, take: pageSize, orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: { id: true, title: true, status: true, authorName: true, updatedAt: true, _count: { select: { comments: true } } }
  });
  const reviewer = isAdminRole(user.role);

  return (
    <AdminShell role={user.role} title="Ayudanos a mejorar!" eyebrow="Tickets de mejora"
      action={<Link className="button" href={`${feedbackPath}/nuevo`}>Nuevo ticket</Link>}>
      <section className="plain-card admin-section feedback-card" aria-label={reviewer ? "Todos los tickets" : "Mis tickets"}>
        <h2>{reviewer ? "Todos los tickets" : "Mis tickets"}</h2>
        {tickets.length ? (
          <ul className="feedback-list">
            <FilasContinuas pagina={page}>{tickets.map((ticket) => (
              <li key={ticket.id}>
                <div className="feedback-list-main">
                  <Link className="feedback-title" href={feedbackTicketPath(ticket.id)}>{ticket.title}</Link>
                  <div className="feedback-meta">
                    {reviewer && <span>{ticket.authorName}</span>}
                    <span>{ticket._count.comments} {ticket._count.comments === 1 ? "comentario" : "comentarios"}</span>
                    <time dateTime={ticket.updatedAt.toISOString()}>Actualizado el {formatAuditDate(ticket.updatedAt)}</time>
                  </div>
                </div>
                <span className="feedback-status" data-status={ticket.status}>{feedbackStatusLabels[ticket.status]}</span>
              </li>
            ))}</FilasContinuas>
          </ul>
        ) : <p className="feedback-empty">Todavía no hay tickets.</p>}
      </section>
      <Paginador page={page} totalPages={totalPages} total={total} desde={total ? skip + 1 : 0}
        hasta={Math.min(skip + pageSize, total)} hrefPagina={(number) => hrefDePagina(feedbackPath, query, number)}
        etiqueta="tickets" />
    </AdminShell>
  );
}
