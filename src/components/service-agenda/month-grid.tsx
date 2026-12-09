import Link from "next/link";
import { bordesMes, etiquetaDia, nombreDia, weekdays } from "./calendar";
import styles from "./month.module.css";

type MonthEvent = {
  id: string;
  title: string;
  hour: string;
  stage?: string;
  statusKey: string;
  detail: string;
  href: string;
};
type MonthDay = { date: string; href: string; cards: MonthEvent[] };

function Evento({ trip }: { trip: MonthEvent }) {
  return <span className={styles.event} data-status={trip.statusKey} title={trip.detail}>
    {(trip.hour || trip.stage) && <b>{trip.hour || trip.stage}</b>}
    <span>{trip.title}</span>
  </span>;
}

function FueraDelMes({ fechas }: { fechas: string[] }) {
  return fechas.map(fecha => <span key={fecha} className={styles.outside} aria-hidden="true">{Number(fecha.slice(-2))}</span>);
}

export function MonthGrid({ days, start, today, label, singular, plural }: {
  days: MonthDay[]; start: Date; today: string; label: string; singular: string; plural: string;
}) {
  const borders = bordesMes(start, days.map(day => day.date));
  const busy = days.filter(day => day.cards.length);
  return <>
    <section className={`monthly-calendar ${styles.grid}`} aria-label={`Calendario de ${label}`}>
      {weekdays.map(name => <div className={styles.weekday} key={name}>
        <span>{name}</span><abbr title={name}>{name.slice(0, 3)}</abbr>
      </div>)}
      <FueraDelMes fechas={borders.antes} />
      {days.map(({ date, href, cards }) => {
        const current = date === today;
        const count = cards.length;
        const preview = cards.slice(0, count > 3 ? 2 : 3);
        const remaining = count - preview.length;
        return <Link key={date} href={href} prefetch={false} className={styles.day} data-busy={count > 0 || undefined}
          aria-current={current ? "date" : undefined} data-date={date}
          aria-label={`${etiquetaDia(date, count, singular, plural)}. Ver el día completo`}
          aria-description={preview.map(card => card.detail).join(". ") || undefined}>
          <span className={styles.date}>
            <time dateTime={date}>{Number(date.slice(-2))}</time>
            {current && <span>Hoy</span>}
          </span>
          {count > 0 && <>
            <span className={styles.events}>
              {preview.map(trip => <Evento key={trip.id} trip={trip} />)}
              {remaining > 0 && <span className={styles.more}>+{remaining} más</span>}
            </span>
            <span className={styles.markers} aria-hidden="true">
              {[...new Set(cards.map(trip => trip.statusKey))].map(status =>
                <i key={status} data-status={status} className={styles.dot} />)}
              <b>{count}</b>
            </span>
          </>}
        </Link>;
      })}
      <FueraDelMes fechas={borders.despues} />
    </section>
    {busy.length > 0 && <section className={styles.mobileAgenda} aria-label="Agenda del mes">
      <h2>Agenda del mes</h2>
      {busy.map(({ date, href, cards }) => (
        <div className={styles.mobileDay} key={date}>
          <Link className={styles.mobileDate} href={href} prefetch={false} aria-label={`Ver el día completo, ${etiquetaDia(date, cards.length, singular, plural)}`}>
            <strong>{Number(date.slice(-2))}</strong>
            {nombreDia((borders.antes.length + Number(date.slice(-2)) - 1) % 7)}
          </Link>
          <div>
            {cards.slice(0, 3).map(trip => <Link href={trip.href} key={trip.id} prefetch={false}
              className={styles.mobileTrip} data-status={trip.statusKey} aria-label={trip.detail}>
              <i className={styles.dot} />
              <b>{trip.hour || trip.stage || "—"}</b>
              <span>{trip.title}</span>
            </Link>)}
            {cards.length > 3 && <Link className={styles.more} href={href} prefetch={false}>Ver los {cards.length} {plural} →</Link>}
          </div>
        </div>
      ))}
    </section>}
  </>;
}
