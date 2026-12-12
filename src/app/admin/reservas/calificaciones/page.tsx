import Link from "next/link";
import { TemporalField } from "@/components/temporal/temporal-field";
import { AdminShell } from "@/components/admin-shell";
import { Paginador } from "@/components/admin-list/paginador";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { formatShortCode } from "@/lib/booking/codes";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import { whatsappShareUrl } from "@/lib/booking/voucher";
import { prisma } from "@/lib/db/prisma";
import { siteOrigin } from "@/lib/site-origin";
import { reviewFields } from "@/lib/traveler/reviews";
import { prepararInvitacion } from "./actions";

const path = "/admin/reservas/calificaciones";
export default async function Calificaciones({ searchParams }: {
  searchParams: Promise<{ page?: string; error?: string; invitacion?: string }>
}) {
  const user = await getCurrentAdminOrRedirect();
  const query = await searchParams;
  const total = await prisma.tripReview.count();
  const pages = Math.max(1, Math.ceil(total / 25));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(query.page) || 1)));
  const skip = (page - 1) * 25;
  const benefit = { select: { percent: true, expiresAt: true, redeemedBookingId: true } } as const;
  const [reviews, offer] = await Promise.all([
    prisma.tripReview.findMany({ take: 25, skip, orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      include: { reservation: { select: { code: true, shortCode: true, surveyOffer: benefit } },
        excursionBooking: { select: { shortCode: true, surveyOffer: benefit, excursion: { select: { name: true } } } } } }),
    query.invitacion ? prisma.surveyOffer.findUnique({ where: { id: query.invitacion } }) : null
  ]);
  const message = offer && !offer.coupon && +offer.expiresAt > Date.now() ? whatsappShareUrl(offer.authorizedPhone,
    `Hola, somos La Araucana. ¿Cómo fue tu viaje? Si completás nuestra encuesta privada, recibís un ${offer.percent}% de descuento en una excursión, cualquiera sea tu opinión. Podés canjearlo en la oficina hasta el ${formatTravelDay(argentinaDateKey(offer.expiresAt))}. Entrá con el correo de tu reserva: ${await siteOrigin()}/mis-viajes?vista=historial`) : null;
  return <AdminShell role={user.role} title="Calificaciones" eyebrow="Reservas"
    action={<Link className="ghost-button" href="/admin/reservas">Volver a reservas</Link>}>
    <details className="plain-card" open={query.error ? true : undefined}>
      <summary>Invitar por WhatsApp con un descuento</summary>
      <form action={prepararInvitacion} className="admin-form-grid">
        <label>Código corto de reserva<input name="reserva" required maxLength={9} placeholder="XXXX-XXXX" /></label>
        <label>Descuento en una excursión (%)<input name="percent" type="number" min="1" max="99" required /></label>
        <TemporalField label="Canje hasta" name="vence" kind="date" min={argentinaDateKey()} required />
        <label><input type="checkbox" name="consentimiento" required /> El titular autorizó recibir esta promoción en el WhatsApp de la reserva.</label>
        <button className="ghost-button">Preparar invitación</button>
      </form>
    </details>
    {query.error && <p role="alert">{query.error}</p>}
    {message && offer && <p>Invitación preparada · {offer.authorizedPhone} · {offer.percent}% hasta el {formatTravelDay(argentinaDateKey(offer.expiresAt))}. <a className="button" href={message} target="_blank" rel="noreferrer">Abrir WhatsApp</a></p>}
    {!reviews.length ? <p>Todavía no hay encuestas por aspecto.</p> :
      <div className="table-scroll"><table className="data-table"><caption>Encuestas privadas por reserva · puntajes de 1 a 5</caption>
        <thead><tr><th>Última respuesta</th><th>Reserva</th>{reviewFields.map(f => <th key={f.key}>{f.label}</th>)}<th>Comentario</th><th>Descuento en excursión</th></tr></thead>
        <tbody>{reviews.map(r => {
          const reward = r.reservation?.surveyOffer ?? r.excursionBooking?.surveyOffer;
          return <tr key={r.id}><td>{formatTravelDay(argentinaDateKey(r.updatedAt))}</td>
          <td>{r.reservation ? <Link href={"/admin/reservas/" + r.reservation.code}>{formatShortCode(r.reservation.shortCode)}</Link>
            : r.excursionBooking && <>{r.excursionBooking.excursion.name} · {formatShortCode(r.excursionBooking.shortCode)}</>}</td>
          {reviewFields.map(f => <td key={f.key}>{r[f.key] ?? "No aplica"}</td>)}<td>{r.comment ?? "—"}</td>
          <td>{reward ? `${reward.percent}% · ${reward.redeemedBookingId ? "Canjeado" : +reward.expiresAt <= Date.now() ? "Vencido" : "Disponible"}` : "—"}</td>
        </tr>})}</tbody>
      </table></div>}
    <Paginador page={page} totalPages={pages} total={total} desde={skip + 1} hasta={skip + reviews.length} etiqueta="calificaciones" hrefPagina={n => path + "?page=" + n} />
  </AdminShell>;
}
