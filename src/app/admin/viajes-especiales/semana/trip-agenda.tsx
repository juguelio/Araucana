import Link from "next/link";
import { IconoPin } from "@/components/route-place-icons";
import { fechaUTC } from "@/lib/school-runs/week";
import { specialTripsPath as base } from "../view";
import type { loadSpecialTripsCalendar } from "./data";
import styles from "./week.module.css";

type Days = Awaited<ReturnType<typeof loadSpecialTripsCalendar>>["days"];
type Trip = Days[number]["cards"][number];
const weekday = new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });
const previewLimit = 3;

function TripRow({ trip }: { trip: Trip }) {
  const { hour, stage, progress, title, destination, vehicles, passengers, status } = trip;
  return (
    <Link className={styles.trip} href={`${base}/${trip.id}`} prefetch={false}>
      <span className={styles.time}>
        {hour ? <time dateTime={hour}>{hour}</time> : stage ? <strong>{stage}</strong> : <span>Sin horario</span>}
        {progress && <small>{progress}</small>}
      </span>
      <span className={styles.route}>
        <strong>{title}</strong>
        {destination && <span><IconoPin />{destination}</span>}
      </span>
      <span className={styles.fleet}>
        <span data-missing={!vehicles.length && (status.tone === "positive" || status.tone === "warning") || undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="3" width="16" height="16" rx="3" /><path d="M4 12h16M4 7h16M7 19v2m10-2v2M8 15.5h1m6 0h1" />
          </svg>
          {vehicles.length ? `${vehicles.length === 1 ? "Nave" : "Naves"} ${vehicles.join(", ")}` : "Sin nave asignada"}
        </span>
        {passengers && <span>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="9" cy="8" r="3.5" /><path d="M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M16 5a3.5 3.5 0 0 1 0 6.5M18 14a5 5 0 0 1 3.5 5v1" />
          </svg>
          {passengers}
        </span>}
      </span>
      <span className={styles.status} data-tone={status.tone}>{status.label}</span>
      <span className={styles.chevron} aria-hidden="true">›</span>
    </Link>
  );
}

export function TripAgenda({ days, today }: { days: Days; today: string }) {
  return (
    <div className={styles.agenda}>
      {days.map(({ date, cards, href }) => {
        const day = fechaUTC(date)!;
        const label = fullDate.format(day);
        const count = `${cards.length} ${cards.length === 1 ? "viaje" : "viajes"}`;
        const more = cards.length > previewLimit ? `+${cards.length - previewLimit} más` : "";
        const preview = [...cards].sort((a, b) => (a.hour || "24:00").localeCompare(b.hour || "24:00")).slice(0, previewLimit);
        return (
          <article key={date} data-date={date} className={styles.day} aria-label={label}>
            <Link className={styles.date} href={href} prefetch={false} aria-current={date === today ? "date" : undefined}
              aria-label={`Ver el día completo, ${label}, ${count}${more ? `, ${more}` : ""}`}>
              <time dateTime={date}><strong>{day.getUTCDate()}</strong>{month.format(day)}</time>
              <span className={styles.dayName}><strong>{weekday.format(day)}</strong>{count}</span>
              {date === today && <span className={styles.today}>Hoy</span>}
              <span className={styles.openDay}>{more && `${more} · `}Ver el día →</span>
            </Link>
            <div className={styles.trips}>{preview.map(trip => <TripRow key={trip.id} trip={trip} />)}</div>
          </article>
        );
      })}
    </div>
  );
}
