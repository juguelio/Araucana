import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";

export default async function ConsultaWeb({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentReservationsUserOrRedirect();
  const { id } = await params;
  const inquiry = await prisma.bookingNotice.findFirst({
    where: { id, reservationId: null, feedbackTicketId: null },
    select: { name: true, email: true, message: true }
  });
  if (!inquiry?.email) notFound();

  return (
    <AdminShell role={user.role} title="Consulta web" eyebrow="Reservas">
      <article className="plain-card">
        <h2>{inquiry.name}</h2>
        <p className="muted">{inquiry.email}</p>
        <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{inquiry.message}</p>
        <a className="button" href={`mailto:${encodeURIComponent(inquiry.email)}`}>Responder por email</a>
      </article>
    </AdminShell>
  );
}
