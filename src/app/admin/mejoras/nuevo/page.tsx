import { randomUUID } from "node:crypto";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { feedbackPath } from "@/lib/feedback/tickets";
import { createFeedbackTicket } from "../actions";
import { TicketForm } from "../forms";
import "../mejoras.css";

export default async function NewFeedbackTicketPage() {
  const user = await getCurrentOfficeUserOrRedirect();
  return (
    <AdminShell role={user.role} title="Nuevo ticket" eyebrow="Tickets de mejora">
      <section className="plain-card admin-section feedback-card feedback-edit">
        <TicketForm action={createFeedbackTicket} requestId={randomUUID()} cancelHref={feedbackPath} />
      </section>
    </AdminShell>
  );
}
