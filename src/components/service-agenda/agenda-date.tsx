import Link from "next/link";
import { fechaUTC } from "@/lib/school-runs/week";
import styles from "./agenda.module.css";

const weekday = new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: "UTC" });

export function AgendaDate({ date, today, count, href }: {
  date: string; today: string; count: string; href?: string;
}) {
  const day = fechaUTC(date)!;
  const contents = <>
    {date === today && <span className={styles.today}>Hoy</span>}
    <time dateTime={date}><strong>{day.getUTCDate()}</strong>{month.format(day)}</time>
    <span className={styles.dayName}><strong>{weekday.format(day)}</strong>{date.slice(0, 4) !== today.slice(0, 4) ? `${day.getUTCFullYear()} · ` : ""}{count}</span>
    {href && <span className={styles.openDay}>Ver el día →</span>}
  </>;
  if (!href) return <div className={styles.date} aria-current={date === today ? "date" : undefined}>{contents}</div>;
  return <Link className={styles.date} href={href} prefetch={false} aria-current={date === today ? "date" : undefined}
    aria-label={`Ver el día completo, ${day.toLocaleDateString("es-AR", { dateStyle: "full", timeZone: "UTC" })}, ${count}`}>{contents}</Link>;
}
