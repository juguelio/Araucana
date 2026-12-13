import { notFound } from "next/navigation";
import { readReviewScope } from "@/lib/traveler/review-scope";
import Link from "next/link";
import { TemporalField } from "@/components/temporal/temporal-field";
import { AdminShell } from "@/components/admin-shell";
import "./posviaje.css";
import { Indicadores, Respuestas } from "./respuestas";
import { necesitaSeguimiento } from "./seguimiento";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import { eligible, invitationMessage, lookupInvitation } from "@/lib/traveler/survey-invitations";
import { Campana } from "./campana";
import { prisma } from "@/lib/db/prisma";
import { siteOrigin } from "@/lib/site-origin";
import { prepararInvitacion } from "./actions";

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
    query.invitacion ? prisma.surveyOffer.findUnique({ where: { id: query.invitacion }, include: { reservation: { select: { shortCode: true } }, excursionBooking: { select: { shortCode: true } } } }) : null
  ]);
  const code = offer?.reservation?.shortCode ?? offer?.excursionBooking?.shortCode;
  const row = code && await lookupInvitation(code);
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
    <Indicadores />
    <Campana vista={query.cola} pagina={query.lote} busqueda={query.q} />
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
    </> : <>
      {vista === "seguimiento" && query.estado && <p role="status">{query.estado === "atendida" ? "Respuesta marcada como atendida." : "La respuesta cambió. Revisá su estado actual."}</p>}
      {query.equipo && <p role="status">{query.equipo === "guardado" ? "Equipo del viaje guardado." : query.equipo === "cambio" ? "La asignación cambió. Revisá los datos antes de volver a guardar." : "Elegí un chofer y una camioneta de la lista."}</p>}
      <Respuestas seguimiento={vista === "seguimiento"} atendidas={query.atendidas === "1"} pagina={query.page} buscar={query.buscar} scope={vista === "resultados" ? scope : undefined} />
      {vista === "resultados" && <Indicadores />}
    </>}
    </div>
  </AdminShell>;
}
