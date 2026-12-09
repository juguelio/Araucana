import Link from "next/link";
import { IconoPin } from "@/components/route-place-icons";
import { fechaUTC } from "@/lib/school-runs/week";
import { specialTripsPath as base } from "../view";
import { TripActions } from "../trip-actions";
import { TripAssignmentButton } from "./trip-assignment-button";
import type { loadSpecialTripsCalendar } from "./data";
import styles from "./week.module.css";

type Days = Awaited<ReturnType<typeof loadSpecialTripsCalendar>>["days"];
type Trip = Days[number]["cards"][number] & { contact?: string | null; note?: string; range?: string };
export type AgendaDay = { date: string; href: string; cards: Trip[] };
const weekday = new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });
const previewLimit = 3;

function TripRow({ trip, date, label }: { trip: Trip; date: string; label: string }) {
  const { hour, stage, progress, title, destination, vehicles, passengers } = trip;
  return (
    <div className={styles.trip} data-trip={trip.id}>
      <Link className={styles.tripLink} href={`${base}/${trip.id}`} prefetch={false}>
        <span className={styles.time}>
          {hour ? <time dateTime={hour}>{hour}</time> : stage ? <strong>{stage}</strong> : <span>Sin horario</span>}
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
      <TripActions id={trip.id} client={title} version={trip.updatedAt.toISOString()}
        day={date} status={trip.statusKey} cancellationReason={trip.cancellationReason}
        subtitle={[trip.range || label, hour, destination].filter(Boolean).join(" · ")} />
    </div>
  );
}

export function TripAgenda({ days, today, list = false }: { days: AgendaDay[]; today: string; list?: boolean }) {
  return (
    <div className={styles.agenda} data-list={list || undefined}>
      {days.map(({ date, cards, href }) => {
        const day = fechaUTC(date)!;
        const label = fullDate.format(day);
        const count = `${cards.length} ${cards.length === 1 ? "viaje" : "viajes"}`;
        const more = !list && cards.length > previewLimit ? `+${cards.length - previewLimit} más` : "";
        const preview = list ? cards : [...cards].sort((a, b) => (a.hour || "24:00").localeCompare(b.hour || "24:00")).slice(0, previewLimit);
        return (
          <article key={list ? cards[0].id : date} data-date={date} className={styles.day} aria-label={label}>
            <Link className={styles.date} href={href} prefetch={false} aria-current={date === today ? "date" : undefined}
              aria-label={`Ver el día completo, ${label}, ${count}${more ? `, ${more}` : ""}`}>
              <time dateTime={date}><strong>{day.getUTCDate()}</strong>{month.format(day)}</time>
              <span className={styles.dayName}><strong>{weekday.format(day)}</strong>{list && date.slice(0, 4) !== today.slice(0, 4) ? `${day.getUTCFullYear()} · ` : ""}{count}</span>
              {date === today && <span className={styles.today}>Hoy</span>}
              <span className={styles.openDay}>{more && `${more} · `}Ver el día →</span>
            </Link>
            <div className={styles.trips}>{preview.map(trip => <TripRow key={trip.id} trip={trip} date={date} label={label} />)}</div>
          </article>
        );
      })}
    </div>
  );
}
