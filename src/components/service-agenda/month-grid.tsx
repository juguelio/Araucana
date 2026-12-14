import Link from "next/link";
import type { DayPlan } from "@/lib/admin/calendar-event";
import { bordesMes, etiquetaDia, nombreDia, weekdays } from "./calendar";
import { CalendarEventLink } from "./calendar-event-link";
import { PlanSummary } from "./plan-summary";
import styles from "./month.module.css";

type MonthEvent = {
  id: string;
  title: string;
  hour: string;
  stage?: string;
  step?: string;
  plan?: DayPlan;
  statusKey: string;
  detail: string;
  href: string;
  detailHref?: string | null;
};
type MonthDay = { date: string; href: string; cards: MonthEvent[] };

function Evento({ trip, pageDialog }: { trip: MonthEvent; pageDialog?: boolean }) {
  if (trip.plan) return <CalendarEventLink href={trip.href} detailHref={trip.detailHref} name={trip.title}
    title={trip.detail} className={`${styles.event} ${styles.longEvent}`} statusKey={trip.statusKey} pageDialog={pageDialog}>
    <span className={styles.planTitle}><strong>{trip.title}</strong><small>{trip.hour || trip.step}</small></span>
    <PlanSummary plan={trip.plan} />
  </CalendarEventLink>;
  return <CalendarEventLink href={trip.href} detailHref={trip.detailHref} name={trip.title} title={trip.detail} className={styles.event} statusKey={trip.statusKey} pageDialog={pageDialog}>
    {(trip.hour || trip.stage) && <b>{trip.hour || trip.stage}</b>}
    <span>{trip.title}</span>
  </CalendarEventLink>;
}

function FueraDelMes({ fechas }: { fechas: string[] }) {
  return fechas.map(fecha => <span key={fecha} className={styles.outside} aria-hidden="true">{Number(fecha.slice(-2))}</span>);
}

export function MonthGrid({ days, start, today, label, singular, plural, pageDialogs }: {
  days: MonthDay[]; start: Date; today: string; label: string; singular: string; plural: string; pageDialogs?: boolean;
}) {
  const borders = bordesMes(start, days.map(day => day.date));
  const busy = days.filter(day => day.cards.length);
  const dayLinkProps = pageDialogs ? { scroll: false, "aria-haspopup": "dialog" as const } : {};
  return <>
    <section className={`monthly-calendar ${styles.grid}`} aria-label={`Calendario de ${label}`}>
      {weekdays.map(name => <div className={styles.weekday} key={name}>
        <span>{name}</span><abbr title={name}>{name.slice(0, 3)}</abbr>
      </div>)}
      <FueraDelMes fechas={borders.antes} />
      {days.map(({ date, href, cards }) => {
        const current = date === today;
        const count = cards.length;
        const preview = cards.filter((card, i) => i < (count > 3 ? 2 : 3) || card.plan);
        const remaining = count - preview.length;
        const dayLabel = etiquetaDia(date, count, singular, plural);
        return <div key={date} className={styles.day} data-busy={count > 0 || undefined}
          role="group" aria-label={dayLabel + "."} aria-current={current ? "date" : undefined} data-date={date}>
          <Link className={styles.date} href={href} prefetch={false} {...dayLinkProps} aria-current={current ? "date" : undefined}
            aria-label={dayLabel + ". Ver el día completo"} aria-description={preview.map(card => card.detail).join(". ") || undefined}>
            <time dateTime={date}>{Number(date.slice(-2))}</time>
            {current && <span>Hoy</span>}
          </Link>
          {count > 0 && <>
            <span className={styles.events}>
              {preview.map(trip => <Evento key={trip.id} trip={trip} pageDialog={pageDialogs} />)}
              {remaining > 0 && <Link className={styles.more} href={href} prefetch={false} {...dayLinkProps}>+{remaining} más</Link>}
            </span>
            <span className={styles.markers} aria-hidden="true">
              {[...new Set(cards.map(trip => trip.statusKey))].map(status =>
                <i key={status} data-status={status} className={styles.dot} />)}
              <b>{count}</b>
            </span>
          </>}
        </div>;
      })}
      <FueraDelMes fechas={borders.despues} />
    </section>
    {busy.length > 0 && <section className={styles.mobileAgenda} aria-label="Agenda del mes">
      <h2>Agenda del mes</h2>
      {busy.map(({ date, href, cards }) => (
        <div className={styles.mobileDay} key={date}>
          <Link className={styles.mobileDate} href={href} prefetch={false} {...dayLinkProps} aria-label={`Ver el día completo, ${etiquetaDia(date, cards.length, singular, plural)}`}>
            <strong>{Number(date.slice(-2))}</strong>
            {nombreDia((borders.antes.length + Number(date.slice(-2)) - 1) % 7)}
          </Link>
          <div>
            {cards.filter((card, i) => i < 3 || card.plan).map(trip => <CalendarEventLink href={trip.href} detailHref={trip.detailHref} key={trip.id} name={trip.title}
              className={styles.mobileTrip} statusKey={trip.statusKey} title={trip.detail} pageDialog={pageDialogs}>
              <i className={styles.dot} />
              <b>{trip.hour || trip.step || trip.stage || "—"}</b>
              {trip.plan ? <span className={styles.mobilePlan}>
                <strong>{trip.title}</strong>
                <PlanSummary plan={trip.plan} />
              </span> : <span>{trip.title}</span>}
            </CalendarEventLink>)}
            {cards.slice(3).some(card => !card.plan) && <Link className={styles.more} href={href} prefetch={false} {...dayLinkProps}>Ver {cards.length} {plural} →</Link>}
          </div>
        </div>
      ))}
    </section>}
  </>;
}
