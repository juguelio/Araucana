import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { Paginador } from "@/components/admin-list/paginador";
import { prisma } from "@/lib/db/prisma";
import { normalizePassengerPhone } from "@/lib/booking/passenger-contact";
import { formatShortCode, normalizeShortCode } from "@/lib/booking/codes";
import { argentinaDateKey, formatTravelDay } from "@/lib/booking/admin-filters";
import { reviewFields } from "@/lib/traveler/reviews";
import { getAirportServiceOrderBlocks } from "@/lib/airport/service-order-data";
import { crewLine, driverFields, EditarEquipo, Equipo, rideContext, rideFields, tripTime, vehicleFields, type CrewLine } from "./equipo-viaje";
import { atenderCalificacion } from "./actions";
import { necesitaSeguimiento } from "./seguimiento";

const path = "/admin/reservas/calificaciones";
const day = (date: Date) => formatTravelDay(argentinaDateKey(date));
const scoreFields = { driver: true, punctuality: true, vehicle: true, cleanliness: true, valueForMoney: true } as const;

export async function Indicadores() {
  const cohort = { createdAt: { gte: new Date(Date.now() - 30 * 86400000) } };
  const [prepared, issued, redeemed] = await Promise.all([
    prisma.surveyOffer.count({ where: cohort }),
    prisma.surveyOffer.count({ where: { ...cohort, coupon: { not: null } } }),
    prisma.surveyOffer.count({ where: { ...cohort, redeemedBookingId: { not: null } } })
  ]);
  return <section className="sv-band" aria-label="Resultados de las invitaciones">
    <div><h2>De la invitación al canje</h2><p>Invitaciones preparadas en los últimos 30 días</p></div>
    <dl>{[["Preparadas", prepared], ["Cupones emitidos", issued], ["Canjeados", redeemed]].map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

export async function Respuestas({ seguimiento, atendidas, pagina, buscar }: { seguimiento: boolean; atendidas: boolean; pagina?: string; buscar?: string }) {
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
  const total = await prisma.tripReview.count({ where });
  const pages = Math.max(1, Math.ceil(total / 25));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(pagina) || 1)));
  const skip = (page - 1) * 25;
  const benefit = { select: { percent: true, coupon: true, expiresAt: true, redeemedBookingId: true } };
  const passenger = { select: { firstName: true, lastName: true, phone: true } };
  const [reviews, scores] = await Promise.all([
    prisma.tripReview.findMany({ where, skip, take: 25, orderBy: [{ updatedAt: "desc" }, { id: "desc" }], include: {
      reservation: { select: { code: true, shortCode: true, passenger, ...rideFields, surveyOffer: benefit } },
      excursionBooking: { select: { id: true, shortCode: true, passenger, departureAt: true, operatingDriver: { select: driverFields }, operatingVehicle: { select: vehicleFields }, excursion: { select: { id: true, name: true } }, surveyOffer: benefit } }
    } }),
    seguimiento ? null : prisma.tripReview.aggregate({ _avg: scoreFields, _count: scoreFields })
  ]);
  const needsRoster = reviews.some(r => r.excursionBooking);
  const airportDays = new Set(reviews.flatMap(({ reservation }) => {
    const airport = reservation?.airportDetails;
    return airport ? [argentinaDateKey(airport.serviceDate)] : [];
  }));
  const [drivers, vehicles, orders] = await Promise.all([
    needsRoster ? prisma.user.findMany({ where: { role: "DRIVER" }, select: driverFields, orderBy: [{ name: "asc" }, { email: "asc" }] }) : [],
    needsRoster ? prisma.vehicle.findMany({ select: vehicleFields, orderBy: [{ internalNumber: "asc" }, { name: "asc" }] }) : [],
    Promise.all([...airportDays].map(date => getAirportServiceOrderBlocks(date, null, { soloRecorrido: true, incluirVacias: false })))
  ]);
  const reservationIds = new Set(reviews.flatMap(r => r.reservation ? [r.reservation.id] : []));
  const matchingBlocks = orders.flatMap(o => o.blocks).filter(b => b.vehicle && b.passengers.some(p => p.reservationId && reservationIds.has(p.reservationId)));
  const assignmentIds = [...new Set(matchingBlocks.map(b => b.vehicle!.assignmentId))];
  const assignments = assignmentIds.length ? await prisma.airportVehicleAssignment.findMany({
    where: { id: { in: assignmentIds } }, select: { id: true, driver: { select: driverFields }, vehicle: { select: vehicleFields } }
  }) : [];
  const byId = new Map(assignments.map(a => [a.id, a]));
  const airportCrew = new Map<string, CrewLine[]>();
  for (const block of matchingBlocks) {
    const assignment = byId.get(block.vehicle!.assignmentId);
    if (!assignment) continue;
    for (const id of new Set(block.passengers.map(p => p.reservationId))) {
      if (!id || !reservationIds.has(id)) continue;
      const lines = airportCrew.get(id) ?? [];
      lines.push(crewLine("Orden de servicio", assignment));
      airportCrew.set(id, lines);
    }
  }
  const view = seguimiento ? "seguimiento" : "resultados";
  return <>
    <section className="sv-card"><div className="sv-heading"><div><h2>{seguimiento ? "Atención al pasajero" : "Reseñas recibidas"}</h2>
      {seguimiento && <p>Viajes con al menos un aspecto calificado con 1 o 2 sobre 5.</p>}</div>
      {seguimiento && <nav className="sv-filters" aria-label="Estado del seguimiento">
        <Link href={path + "?vista=seguimiento"} aria-current={!atendidas ? "page" : undefined}>Pendientes</Link>
        <Link href={path + "?vista=seguimiento&atendidas=1"} aria-current={atendidas ? "page" : undefined}>Atendidas</Link></nav>}</div>
    {!seguimiento && <form className="sv-search sv-review-search" action={path}>
      <input name="buscar" type="search" maxLength={100} defaultValue={term} placeholder="Nombre o código de reserva" aria-label="Nombre o código de reserva" />
      <button className="ghost-button">Buscar</button>{term && <Link href={path}>Limpiar búsqueda</Link>}
    </form>}
    {reviews.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Pasajero y viaje</th><th>Evaluación</th><th>{seguimiento ? "Seguimiento" : "Beneficio"}</th></tr></thead>
      <tbody>{reviews.map(r => {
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
        return <tr key={r.id}><td><strong>{name.firstName} {name.lastName}</strong><small className="sv-trip">{trip.title} · {trip.when}</small>
          <Link href={href}>{formatShortCode(booking.shortCode)} ↗</Link>
          <Equipo lines={trip.crew} missing={trip.missing} />
          {outing && <EditarEquipo bookingId={outing.id} unit={excursionCrew} drivers={drivers} vehicles={vehicles} view={view} attended={atendidas} page={page} buscar={term} />}
          </td>
          <td><small>Reseña del {day(r.updatedAt)}</small><div className="sv-aspects">{reviewFields.filter(({ key }) => !seguimiento || (r[key] !== null && r[key]! <= 2)).map(({ key, label }) =>
            <span key={key} className={r[key] !== null && r[key]! <= 2 ? "sv-flag" : undefined}>{label} <b>{r[key] ?? "N/A"}</b></span>)}</div>{r.comment && <p className="sv-comment">{r.comment}</p>}</td>
          <td>{seguimiento ? r.handledAt ? <><strong>Atendida</strong><small>{r.handledBy} · {day(r.handledAt)}</small></> : <form action={atenderCalificacion}>
            {phone && <a href={"tel:" + phone}>Llamar al pasajero</a>}
            <input type="hidden" name="id" value={r.id} /><input type="hidden" name="version" value={r.updatedAt.toISOString()} />
            <button className="ghost-button">Marcar atendida</button></form> : reward ? reward.percent + "% · " + status : "Sin promoción"}</td></tr>;
      })}</tbody></table></div> : <p className="sv-empty">{seguimiento ? (atendidas ? "Todavía no se marcaron respuestas como atendidas." : "No quedan respuestas con puntajes bajos por atender.") : term ? "Ninguna reseña coincide con la búsqueda." : "Todavía no hay encuestas respondidas."}</p>}
      <Paginador page={page} total={total} totalPages={pages} desde={skip + 1} hasta={Math.min(total, skip + 25)} etiqueta="respuestas"
        hrefPagina={p => path + "?vista=" + view + "&page=" + p + (atendidas ? "&atendidas=1" : "") + (term ? "&buscar=" + encodeURIComponent(term) : "")} />
    </section>
    {scores && <section className="sv-card"><h2>Calidad del servicio</h2><p>Promedios históricos sobre 5, según las respuestas de los pasajeros.</p>
      <div className="sv-scores">{reviewFields.map(({ key, label }) => {
        const avg = scores._avg[key];
        return <div key={key}><strong>{label}</strong><span>{avg === null ? "Sin datos" : avg.toLocaleString("es-AR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</span>
          <meter min="0" max="5" value={avg ?? 0} aria-label={label} /><small>{scores._count[key]} respuestas</small></div>;
      })}</div></section>}
  </>;
}
