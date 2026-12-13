import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Paginador } from "@/components/admin-list/paginador";
import { prisma } from "@/lib/db/prisma";
import { normalizePassengerPhone } from "@/lib/booking/passenger-contact";
import { formatShortCode, normalizeShortCode } from "@/lib/booking/codes";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import { reviewFields } from "@/lib/traveler/reviews";
import { reviewWhere, reviewScopeName, type ReviewScope } from "@/lib/traveler/review-scope";
import { crewLine, driverFields, airportCrewForReviews, rideContext, rideFields, tripTime, vehicleFields } from "@/lib/traveler/review-crew";
import { EditarEquipo, Equipo } from "./equipo-viaje";
import { atenderCalificacion } from "./actions";
import { necesitaSeguimiento } from "./seguimiento";

const path = "/admin/reservas/calificaciones";
const day = (date: Date) => formatTravelDay(argentinaDateKey(date));
const scoreFields = { driver: true, punctuality: true, vehicle: true, cleanliness: true, valueForMoney: true } as const;

export async function Indicadores() {
  const cohort = { createdAt: { gte: new Date(Date.now() - 30 * 86400000) } };
  const [prepared, sent, issued, redeemed] = await Promise.all([
    prisma.surveyOffer.count({ where: cohort }),
    prisma.surveyOffer.count({ where: { ...cohort, sentRecordedAt: { not: null } } }),
    prisma.surveyOffer.count({ where: { ...cohort, coupon: { not: null } } }),
    prisma.surveyOffer.count({ where: { ...cohort, redeemedBookingId: { not: null } } })
  ]);
  return <section className="sv-band" aria-label="Resultados de las invitaciones">
    <div><h2>De la invitación al canje</h2><p>Invitaciones preparadas en los últimos 30 días</p></div>
    <dl>{[["Invitaciones creadas", prepared], ["Envíos registrados", sent], ["Cupones emitidos", issued], ["Cupones canjeados", redeemed]].map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

export async function Respuestas({ seguimiento, atendidas, pagina, buscar, scope }: { seguimiento: boolean; atendidas: boolean; pagina?: string; buscar?: string; scope?: ReviewScope }) {
  const where: Prisma.TripReviewWhereInput = seguimiento ? { ...necesitaSeguimiento, handledAt: atendidas ? { not: null } : null } : {};
  const term = seguimiento ? "" : (buscar ?? "").trim().slice(0, 100);
  if (term) {
    const passenger = { AND: term.split(/\s+/).map(word => {
      const contains = word.replace(/[\\%_]/g, "\\$&");
      return { OR: [{ firstName: { contains, mode: "insensitive" as const } }, { lastName: { contains, mode: "insensitive" as const } }] };
    }) };
    const code = normalizeShortCode(term);
    const booking = { OR: [{ passenger }, ...(code.length === 8 ? [{ shortCode: code }] : [])] };
    where.OR = [{ reservation: booking }, { excursionBooking: booking }];
  }
  if (scope) where.AND = await reviewWhere(scope);
  const total = await prisma.tripReview.count({ where });
  const pages = Math.max(1, Math.ceil(total / 25));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(pagina) || 1)));
  const skip = (page - 1) * 25;
  const benefit = { select: { percent: true, coupon: true, expiresAt: true, redeemedBookingId: true } };
  const passenger = { select: { id: true, crmProfileId: true, firstName: true, lastName: true, phone: true } };
  const [reviews, scores, scopeName] = await Promise.all([
    prisma.tripReview.findMany({ where, skip, take: 25, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], include: {
      reservation: { select: { code: true, shortCode: true, passenger, referredBy: true, ...rideFields, surveyOffer: benefit } },
      excursionBooking: { select: { id: true, shortCode: true, passenger, departureAt: true, operatingDriver: { select: driverFields }, operatingVehicle: { select: vehicleFields }, excursion: { select: { id: true, name: true } }, surveyOffer: benefit } }
    } }),
    seguimiento ? null : prisma.tripReview.aggregate({ where, _avg: scoreFields, _count: scoreFields }),
    scope ? reviewScopeName(scope) : null
  ]);
  const needsRoster = reviews.some(r => r.excursionBooking);
  const [drivers, vehicles, airportCrew] = await Promise.all([
    needsRoster ? prisma.user.findMany({ where: { role: "DRIVER" }, select: driverFields, orderBy: [{ name: "asc" }, { email: "asc" }] }) : [],
    needsRoster ? prisma.vehicle.findMany({ select: vehicleFields, orderBy: [{ internalNumber: "asc" }, { name: "asc" }] }) : [],
    airportCrewForReviews(reviews.flatMap(r => r.reservation ? [r.reservation] : []))
  ]);
  const view = seguimiento ? "seguimiento" : "resultados";
  return <>
    <section className="sv-card"><div className="sv-heading"><div><h2>{seguimiento ? "Atención al pasajero" : scope ? "Reseñas de " + (scopeName || "la ficha") : "Reseñas recibidas"}</h2>
      {seguimiento && <p>Viajes con al menos un aspecto calificado con 1 o 2 sobre 5.</p>}</div>
      {seguimiento && <nav className="sv-filters" aria-label="Estado del seguimiento">
        <Link href={path + "?vista=seguimiento"} aria-current={!atendidas ? "page" : undefined}>Pendientes</Link>
        <Link href={path + "?vista=seguimiento&atendidas=1"} aria-current={atendidas ? "page" : undefined}>Atendidas</Link></nav>}</div>
    {!seguimiento && <form className="sv-search sv-review-search" action={path}>
      {scope && <><input type="hidden" name="tipo" value={scope.kind} /><input type="hidden" name="ficha" value={scope.id} /></>}
      <input name="buscar" type="search" maxLength={100} defaultValue={term} placeholder="Nombre o código de reserva" aria-label="Nombre o código de reserva" />
      <button className="ghost-button">Buscar</button>{term && <Link href={scope ? path + "?" + new URLSearchParams({ tipo: scope.kind, ficha: scope.id }) : path}>Limpiar búsqueda</Link>}
    </form>}
    {reviews.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Pasajero y viaje</th><th>Evaluación</th><th>{seguimiento ? "Seguimiento" : "Beneficio"}</th></tr></thead>
      <tbody><FilasContinuas pagina={page}>{reviews.map(r => {
        const ride = r.reservation;
        const outing = r.excursionBooking;
        const booking = ride ?? outing;
        if (!booking) return null;
        const name = booking.passenger;
        const excursionCrew = { driver: outing?.operatingDriver ?? null, vehicle: outing?.operatingVehicle ?? null };
        const trip = ride ? rideContext(ride, airportCrew.get(ride.id) ?? []) : {
          title: outing!.excursion.name, when: tripTime(outing!.departureAt),
          crew: excursionCrew.driver || excursionCrew.vehicle ? [crewLine("Registrado en la reserva", excursionCrew)] : []
        };
        const href = ride ? "/admin/reservas/" + encodeURIComponent(ride.code) : "/admin/excursiones/planilla?" + new URLSearchParams({ date: argentinaDateKey(outing!.departureAt), excursion: outing!.excursion.id });
        const phone = normalizePassengerPhone(name.phone);
        const reward = booking.surveyOffer;
        const status = reward?.redeemedBookingId ? "Canjeado" : reward && +reward.expiresAt <= Date.now() ? "Vencido" : reward?.coupon ? "Disponible" : "Sin emitir";
        return <tr key={r.id}><td><Link href={`/admin/pasajeros/${name.crmProfileId ?? name.id}`}>{name.firstName} {name.lastName}</Link>{ride?.referredBy && <small><Link href={"/admin/clientes?" + new URLSearchParams({ cliente: ride.referredBy, vista: "resenas" })}>{ride.referredBy}</Link></small>}<small className="sv-trip">{trip.title} · {trip.when}</small>
          <Link href={href}>{formatShortCode(booking.shortCode)} ↗</Link>
          <Equipo lines={trip.crew} missing={trip.missing} />
          {outing && <EditarEquipo bookingId={outing.id} unit={excursionCrew} drivers={drivers} vehicles={vehicles} view={view} attended={atendidas} page={page} buscar={term} scope={scope} />}
          </td>
          <td><small>Reseña del {day(r.updatedAt)}</small><div className="sv-aspects">{reviewFields.filter(({ key }) => !seguimiento || (r[key] !== null && r[key]! <= 2)).map(({ key, label }) =>
            <span key={key} className={r[key] !== null && r[key]! <= 2 ? "sv-flag" : undefined}>{label} <b>{r[key] ?? "N/A"}</b></span>)}</div>{r.comment && <p className="sv-comment">{r.comment}</p>}</td>
          <td>{seguimiento ? r.handledAt ? <><strong>Atendida</strong><small>{r.handledBy} · {day(r.handledAt)}</small></> : <form action={atenderCalificacion}>
            {phone && <a href={"tel:" + phone}>Llamar al pasajero</a>}
            <input type="hidden" name="id" value={r.id} /><input type="hidden" name="version" value={r.updatedAt.toISOString()} />
            <button className="ghost-button">Marcar atendida</button></form> : reward ? reward.percent + "% · " + status : "Sin promoción"}</td></tr>;
      })}</FilasContinuas></tbody></table></div> : <p className="sv-empty">{seguimiento ? (atendidas ? "Todavía no se marcaron respuestas como atendidas." : "No quedan respuestas con puntajes bajos por atender.") : term ? "Ninguna reseña coincide con la búsqueda." : "Todavía no hay encuestas respondidas."}</p>}
      <Paginador page={page} total={total} totalPages={pages} desde={skip + 1} hasta={Math.min(total, skip + 25)} etiqueta="respuestas"
        hrefPagina={p => path + "?vista=" + view + "&page=" + p + (scope ? "&" + new URLSearchParams({ tipo: scope.kind, ficha: scope.id }) : "") + (atendidas ? "&atendidas=1" : "") + (term ? "&buscar=" + encodeURIComponent(term) : "")} />
    </section>
    {scores && <section className="sv-card"><h2>Calidad del servicio</h2><p>Promedios históricos sobre 5, según las respuestas de los pasajeros.</p>
      <div className="sv-scores">{reviewFields.map(({ key, label }) => {
        const avg = scores._avg[key];
        return <div key={key}><strong>{label}</strong><span>{avg === null ? "Sin datos" : avg.toLocaleString("es-AR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</span>
          <meter min="0" max="5" value={avg ?? 0} aria-label={label} /><small>{scores._count[key]} respuestas</small></div>;
      })}</div></section>}
  </>;
}
