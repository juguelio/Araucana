import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Paginador } from "@/components/admin-list/paginador";
import { prisma } from "@/lib/db/prisma";
import { formatShortCode, normalizeShortCode } from "@/lib/booking/codes";

const path = "/admin/reservas/calificaciones";
const fecha = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", day: "numeric", month: "short", year: "numeric" });
const booking = { shortCode: true, passenger: { select: { firstName: true, lastName: true } }, review: { select: { id: true } } } as const;

export async function HistorialInvitaciones({ busqueda, pagina }: { busqueda: string; pagina?: string }) {
  const term = busqueda.trim().slice(0, 100);
  const name = term.split(/\s+/).map(word => {
    const contains = word.replace(/[\\%_]/g, "\\$&");
    return { OR: [{ firstName: { contains, mode: "insensitive" as const } }, { lastName: { contains, mode: "insensitive" as const } }] };
  });
  const code = normalizeShortCode(term);
  const match = { OR: [{ passenger: { AND: name } }, ...(code ? [{ shortCode: { contains: code } }] : [])] };
  const where: Prisma.SurveyOfferWhereInput = term ? { OR: [{ reservation: match }, { excursionBooking: match }] } : {};
  const total = await prisma.surveyOffer.count({ where });
  const pages = Math.max(1, Math.ceil(total / 15));
  const page = Math.max(1, Math.min(pages, Math.floor(Number(pagina) || 1)));
  const skip = (page - 1) * 15;
  const offers = await prisma.surveyOffer.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take: 15,
    include: { reservation: { select: booking }, excursionBooking: { select: booking } } });
  return <>
    <p className="sv-queue-help">El envío queda registrado cuando alguien de la oficina confirma que tocó Enviar en WhatsApp.</p>
    {offers.length ? <div className="table-scroll"><table className="data-table" aria-label="Historial de invitaciones">
      <thead><tr><th>Pasajero y reserva</th><th>Estado del mensaje</th><th>Encuesta</th></tr></thead><tbody><FilasContinuas pagina={page}>
      {offers.map(offer => {
        const trip = offer.reservation ?? offer.excursionBooking;
        if (!trip) return null;
        return <tr key={offer.id}><td><strong>{trip.passenger.firstName} {trip.passenger.lastName}</strong>
          <small>{formatShortCode(trip.shortCode)} · Preparada el {fecha.format(offer.createdAt)}</small></td>
          <td>{offer.sentRecordedAt ? <><strong>Envío registrado</strong><small>{fecha.format(offer.sentRecordedAt)} · {offer.sentRecordedBy}</small></> : "Envío sin confirmar"}
          <small><Link href={path + "?" + new URLSearchParams({ vista: "invitaciones", cola: "preparadas", invitacion: offer.id }) + "#mensaje"}>Ver invitación</Link></small></td>
          <td>{trip.review ? "Respondida" : offer.expiresAt <= new Date() ? "Invitación vencida" : "Pendiente"}</td></tr>;
      })}
      </FilasContinuas></tbody></table></div> : <p className="sv-empty">{term ? "Ninguna invitación coincide con la búsqueda." : "Todavía no se prepararon invitaciones."}</p>}
    <Paginador page={page} total={total} totalPages={pages} desde={skip + 1} hasta={Math.min(skip + 15, total)} etiqueta="invitaciones"
      hrefPagina={n => path + "?" + new URLSearchParams({ cola: "preparadas", lote: String(n), ...(term ? { q: term } : {}) })} />
  </>;
}
