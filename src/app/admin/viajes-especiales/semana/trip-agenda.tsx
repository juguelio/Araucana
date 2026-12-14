import { AgendaDate } from "@/components/service-agenda/agenda-date";
import Link from "next/link";
import { IconoPin } from "@/components/route-place-icons";
import { fechaUTC } from "@/lib/school-runs/week";
import { agendaHref } from "../view";
import { TripActions } from "../trip-actions";
import { TripAssignmentButton } from "./trip-assignment-button";
import type { tripCard } from "./data";
import styles from "@/components/service-agenda/agenda.module.css";

type Trip = ReturnType<typeof tripCard> & { progress: string; contact?: string | null; note?: string; range?: string };
export type AgendaDay = { date: string; href: string; cards: Trip[] };
const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });

function TripRow({ trip, date, label }: { trip: Trip; date: string; label: string }) {
  const { hour, progress, title, destination, vehicles, passengers } = trip;
  return (
    <div className={styles.trip} data-trip={trip.id}>
      <Link className={styles.tripLink} href={agendaHref(trip)} prefetch={false}>
        <span className={styles.time}>
          {hour ? <time dateTime={hour}>{hour}</time> : <span>Sin horario</span>}
          {progress && <small>{progress}</small>}
        </span>
        <span className={styles.route}>
          <strong>{title}</strong>
          {(destination || trip.range || trip.contact || trip.note) && <span className={styles.description}>
            {destination && <span><IconoPin />{destination}</span>}
            {trip.range && <small>{trip.range}</small>}
            {trip.contact && <small>{trip.contact}</small>}
            {trip.note && <small className={styles.note}>{trip.note}</small>}
          </span>}
        </span>
      </Link>
      <span className={styles.fleet}>
        <span data-missing={trip.needsVehicle || undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="3" width="16" height="16" rx="3" /><path d="M4 12h16M4 7h16M7 19v2m10-2v2M8 15.5h1m6 0h1" />
          </svg>
          {trip.needsVehicle ? <TripAssignmentButton id={trip.id} client={title} date={date} />
            : vehicles.length ? `${vehicles.length === 1 ? "Nave" : "Naves"} ${vehicles.join(", ")}` : "Sin nave asignada"}
        </span>
        {passengers && <span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="9" cy="8" r="3.5" /><path d="M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M16 5a3.5 3.5 0 0 1 0 6.5M18 14a5 5 0 0 1 3.5 5v1" />
          </svg>
          {passengers}
        </span>}
      </span>
      {trip.reservationCode ? <Link className="ghost-button" href={agendaHref(trip)}>{trip.status.label} · Ver reserva</Link> : <TripActions id={trip.id} client={title} version={trip.updatedAt.toISOString()}
        day={date} status={trip.statusKey} cancellationReason={trip.cancellationReason}
        subtitle={[trip.range || label, hour, destination].filter(Boolean).join(" · ")} />}
    </div>
  );
}

export function TripAgenda({ days, today }: { days: AgendaDay[]; today: string }) {
  return (
    <div className={styles.agenda}>
      {days.map(({ date, cards, href }) => {
        const day = fechaUTC(date)!;
        const label = fullDate.format(day);
        const count = `${cards.length} ${cards.length === 1 ? "viaje" : "viajes"}`;
        return (
          <article key={cards[0].id} data-date={date} className={styles.day} aria-label={label}>
            <AgendaDate date={date} today={today} count={count} href={href} />
            <div className={styles.trips}>{cards.map(trip => <TripRow key={trip.id} trip={trip} date={date} label={label} />)}</div>
          </article>
        );
      })}
    </div>
  );
}
