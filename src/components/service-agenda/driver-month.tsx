import type { ReactNode } from "react";
import Link from "next/link";
import { semanasMes, nombreDia } from "./calendar";
import styles from "./month.module.css";

const monthName = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: "UTC" });
const nombreFecha = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });

export function DriverMonth<T>({ dates, today, drivers, monthLabel, href, singular, plural, alwaysShow, renderService, renderDayAction }: {
  dates: string[];
  today: string;
  drivers: { clave: string; nombre: string; total: number; dias: Map<string, T[]> }[];
  monthLabel: string;
  href: (date: string) => string;
  singular: string;
  plural: string;
  alwaysShow?: (item: T) => boolean;
  renderService: (item: T, date: string) => ReactNode;
  renderDayAction?: (driver: { clave: string; nombre: string }, date: string, trips: T[]) => ReactNode;
}) {
  return <section className={styles.drivers} aria-label={monthLabel}>
    {semanasMes(dates).map(week => {
      const active = drivers.filter(driver => week.some(date => date && driver.dias.has(date)));
      const datesInMonth = week.filter(date => date !== "");
      const start = new Date(datesInMonth[0]);
      const end = new Date(datesInMonth[datesInMonth.length - 1]);
      const label = `${start.getUTCDate()}${datesInMonth.length > 1 ? " al " + end.getUTCDate() : ""} ${monthName.format(start)}`;
      return <table key={datesInMonth[0]} className={styles.week} aria-label={`Choferes · ${label}`}>
        <thead>
          <tr>
            <th scope="col">{label}</th>
            {week.map((date, weekday) => date ? (
              <th key={date} scope="col" data-date={date} data-today={date === today || undefined}>
                <Link href={href(date)} prefetch={false} aria-current={date === today ? "date" : undefined}
                  aria-label={`Ver el día completo, ${nombreFecha.format(new Date(date))}`}>
                  {nombreDia(weekday)} <strong>{Number(date.slice(-2))}</strong>
                </Link>
              </th>
            ) : <td key={weekday} aria-hidden="true" />)}
          </tr>
        </thead>
        <tbody>
          {!active.length && <tr><td colSpan={8} className={styles.noTrips}>Sin {plural} esta semana</td></tr>}
          {active.map(driver => (
            <tr key={driver.clave}>
              <th scope="row" data-unassigned={driver.clave === "sin-chofer" || undefined}>
                <strong>{driver.nombre}</strong>
                <small>{driver.total} {driver.total === 1 ? singular : plural} en el mes</small>
              </th>
              {week.map((date, weekday) => {
                const trips = driver.dias.get(date);
                if (!trips?.length) return <td key={weekday} data-today={date === today || undefined} data-outside={!date || undefined} />;
                const preview = trips.filter((trip, i) => i < 3 || alwaysShow?.(trip));
                const remaining = trips.length - preview.length;
                return <td key={weekday} data-today={date === today || undefined}>
                  <span className={styles.weekDate}>{nombreDia(weekday)} {Number(date.slice(-2))}</span>
                  <div>
                    {preview.map(trip => renderService(trip, date))}
                    {remaining > 0 && <Link href={href(date)} className={styles.more} prefetch={false}>+{remaining} más</Link>}
                    {renderDayAction?.(driver, date, trips)}
                  </div>
                </td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>;
    })}
  </section>;
}
