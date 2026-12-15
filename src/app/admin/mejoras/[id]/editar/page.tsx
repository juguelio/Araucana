import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { permissions, feedbackScope, feedbackTicketPath } from "@/lib/feedback/tickets";
import { editFeedbackTicket } from "../../actions";
import { TicketForm } from "../../forms";
import "../../mejoras.css";

export default async function EditFeedbackTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentOfficeUserOrRedirect();
  const { id } = await params;
  const ticket = await prisma.feedbackTicket.findFirst({
    where: { id, ...feedbackScope(user) },
    select: { authorId: true, developerId: true, status: true, title: true, description: true, version: true }
  });
  if (!ticket || !permissions(ticket, user).edit) notFound();

  return (
    <AdminShell role={user.role} title="Editar ticket" eyebrow="Tickets de mejora">
      <section className="plain-card admin-section feedback-card feedback-edit">
        <TicketForm action={editFeedbackTicket.bind(null, id, ticket.version)} ticket={ticket} cancelHref={feedbackTicketPath(id)} />
      </section>
    </AdminShell>
  );
}
