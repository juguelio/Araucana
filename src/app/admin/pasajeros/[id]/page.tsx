import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { ResenasDeFicha } from "../../reservas/calificaciones/resenas-de-ficha";

export default async function FichaPasajero({ params }: { params: Promise<{ id: string }> }) {
  const actor = await getCurrentAdminOrRedirect();
  const { id } = await params;
  const passenger = await prisma.passenger.findUnique({ where: { id }, select: { firstName: true, lastName: true, email: true, phone: true, crmProfileId: true } });
  if (!passenger) notFound();
  if (passenger.crmProfileId) redirect("/admin/pasajeros/" + passenger.crmProfileId);
  return <AdminShell role={actor.role} title={passenger.firstName + " " + passenger.lastName} eyebrow="CRM · Pasajeros"
    action={<Link className="ghost-button" href="/admin/pasajeros">Volver a pasajeros</Link>}>
    <p>{[passenger.email, passenger.phone].filter(Boolean).join(" · ")}</p>
    <ResenasDeFicha scope={{ kind: "pasajero", id }} />
  </AdminShell>;
}
