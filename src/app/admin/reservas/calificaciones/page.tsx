import { notFound } from "next/navigation";
import { readReviewScope } from "@/lib/traveler/review-scope";
import Link from "next/link";
import { formatShortCode } from "@/lib/booking/codes";
import { TemporalField } from "@/components/temporal/temporal-field";
import { AdminShell } from "@/components/admin-shell";
import "./posviaje.css";
import { Indicadores, Respuestas } from "./respuestas";
import { necesitaSeguimiento } from "./seguimiento";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import { eligible, invitationMessage, invitationByBooking } from "@/lib/traveler/survey-invitations";
import { Campana } from "./campana";
import { prisma } from "@/lib/db/prisma";
import { siteOrigin } from "@/lib/site-origin";
import { prepararInvitacion, registrarEnvio } from "./actions";

const path = "/admin/reservas/calificaciones";
export default async function Calificaciones({ searchParams }: {
  searchParams: Promise<{ tipo?: string; ficha?: string; buscar?: string; equipo?: string; vista?: string; atendidas?: string; estado?: string; q?: string; page?: string; error?: string; invitacion?: string; cola?: string; lote?: string }>
}) {
  const user = await getCurrentAdminOrRedirect();
  const query = await searchParams;
  const scope = readReviewScope(query.tipo, query.ficha);
  if ((query.tipo || query.ficha) && !scope) notFound();
  // Los enlaces previos a invitaciones y sus errores siguen abriendo la cola correcta.
  const campaignLink = Boolean(query.cola || query.lote || query.error || query.invitacion);
  const vista = query.vista === "seguimiento" ? "seguimiento"
    : query.vista === "invitaciones" || (!query.vista && campaignLink) ? "invitaciones" : "resultados";
  const [pending, offer] = await Promise.all([
    prisma.tripReview.count({ where: { ...necesitaSeguimiento, handledAt: null } }),
    query.invitacion ? prisma.surveyOffer.findUnique({ where: { id: query.invitacion } }) : null
  ]);
  const row = offer?.reservationId ? await invitationByBooking(offer.reservationId, "traslado") :
    offer?.excursionBookingId ? await invitationByBooking(offer.excursionBookingId, "excursion") : null;
  const message = offer && row && eligible(row, new Date()) && row.email === offer.recipientEmail && row.phone === offer.authorizedPhone &&
    !offer.coupon && +offer.expiresAt > Date.now() ? invitationMessage(offer, await siteOrigin(), row.shortCode) : null;
  return <AdminShell role={user.role} title="Reseñas de pasajeros" eyebrow="Reservas"
    action={<Link className="ghost-button" href="/admin/reservas">Volver a reservas</Link>}>
    <div className="sv-workspace">
    <nav className="sv-nav" aria-label="Secciones de posviaje">
      <Link aria-current={vista === "resultados" ? "page" : undefined} href={path + "?vista=resultados"}>Todas las reseñas</Link>
      <Link aria-current={vista === "seguimiento" ? "page" : undefined} href={path + "?vista=seguimiento"}>Seguimiento <b>{pending}</b></Link>
      <Link aria-current={vista === "invitaciones" ? "page" : undefined} href={path + "?vista=invitaciones"}>Invitaciones</Link>
    </nav>
    {vista === "invitaciones" ? <>
    {query.error && <p role="alert">{query.error}</p>}
    {query.estado === "autorizadas" && <p role="status">Tanda autorizada. Las invitaciones listas aparecen en el historial. Las demás esperan el cierre del traslado y el plazo configurado.</p>}
    {query.estado === "llegada" && <p role="status">Llegada confirmada. La invitación estará disponible al cumplirse la espera configurada.</p>}
    {query.estado === "eliminada" && <p role="status">Campaña eliminada. Las invitaciones anteriores siguen en el historial.</p>}
    {offer && row && <section id="mensaje" className="sv-card sv-message" aria-label="Invitación seleccionada">
      <h2>Invitación de {row.name}</h2>
      <p>Reserva <Link href={row.detailPath}>{formatShortCode(row.shortCode)}</Link> · WhatsApp {offer.authorizedPhone} · {offer.percent}% hasta el {formatTravelDay(argentinaDateKey(offer.expiresAt))}</p>
      {offer.sentRecordedAt ? <p role="status"><strong>Envío registrado</strong> el {formatTravelDay(argentinaDateKey(offer.sentRecordedAt))} por {offer.sentRecordedBy}.</p>
        : <p><strong>Envío sin confirmar.</strong> Si ya tocaste Enviar en WhatsApp, registralo acá.</p>}
      {message ? <details><summary>Ver texto del mensaje</summary><p>{new URL(message).searchParams.get("text")}</p>{offer.sentRecordedAt && <a className="table-link" href={message} target="_blank" rel="noreferrer">Volver a abrir el chat ↗</a>}</details>
        : <p>{row.review ? "El pasajero ya respondió la encuesta." : +offer.expiresAt <= Date.now() ? "La invitación venció." : "Revisá el estado y los datos de contacto de la reserva antes de escribirle."}</p>}
      <div className="form-actions">
        {message && !offer.sentRecordedAt && <a className="button" href={message} target="_blank" rel="noreferrer">Abrir chat en WhatsApp ↗</a>}
        {!offer.sentRecordedAt && <form action={registrarEnvio}>
          <input type="hidden" name="invitacion" value={offer.id} /><button className="ghost-button">Ya lo envié</button>
        </form>}
      </div>
    </section>}
    <Campana vista={query.cola} pagina={query.lote} busqueda={query.q} />
    <details className="plain-card">
      <summary>Invitar con un código de reserva</summary>
      <form action={prepararInvitacion} className="admin-form-grid">
        <label>Código corto de reserva<input name="reserva" required maxLength={9} placeholder="XXXX-XXXX" /></label>
        <label>Descuento en una excursión (%)<input name="percent" type="number" min="1" max="99" required /></label>
        <TemporalField label="Canje hasta" name="vence" kind="date" min={argentinaDateKey()} required />
        <label><input type="checkbox" name="consentimiento" required /> El titular autorizó recibir esta promoción en el WhatsApp de la reserva.</label>
        <button className="ghost-button">Preparar invitación</button>
      </form>
    </details>
    <Indicadores />
    </> : <>
      {vista === "seguimiento" && query.estado && <p role="status">{query.estado === "atendida" ? "Respuesta marcada como atendida." : "La respuesta cambió. Revisá su estado actual."}</p>}
      {query.equipo && <p role="status">{query.equipo === "guardado" ? "Equipo del viaje guardado." : query.equipo === "cambio" ? "La asignación cambió. Revisá los datos antes de volver a guardar." : "Elegí un chofer y una camioneta de la lista."}</p>}
      <Respuestas seguimiento={vista === "seguimiento"} atendidas={query.atendidas === "1"} pagina={query.page} buscar={query.buscar} scope={vista === "resultados" ? scope : undefined} />
      {vista === "resultados" && <Indicadores />}
    </>}
    </div>
  </AdminShell>;
}
