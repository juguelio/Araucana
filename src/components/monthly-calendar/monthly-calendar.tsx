import Link from "next/link";
import type { ReactNode } from "react";
import { BarraDelMes } from "@/components/modulo/modulo";
import type { calendarMonth } from "@/lib/admin/monthly-calendar";
import { fechaUTC } from "@/lib/school-runs/week";
import "./monthly-calendar.css";

const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });
const monthTitle = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });

type MonthProps = {
  month: ReturnType<typeof calendarMonth>;
  today: string;
  path: string;
  filters: Record<string, string>;
};

export function MonthCalendarFrame({ month, today, path, filters, children }: MonthProps & { children: ReactNode }) {
  const monthHref = (mes: string) => `${path}?${new URLSearchParams({ mes, ...filters })}`;
  const title = monthTitle.format(month.range.gte);
  return <>
    <BarraDelMes key={month.key} accion={path} mes={month.key} nombre="mes" ocultos={filters}
      anterior={monthHref(month.previous)} siguiente={monthHref(month.next)}
      esteMes={today.startsWith(month.key) ? null : monthHref(today.slice(0, 7))} />
    <section className="monthly-calendar" aria-label={`Calendario de ${title}`}>
      <h2>{title}</h2>
      {children}
    </section>
  </>;
}

export function MonthlyCalendar({ days, singular, plural, ...frame }: MonthProps & {
  days: { date: string; titles: string[]; href: string }[];
  singular: string;
  plural: string;
}) {
  const { month, today } = frame;
  return <MonthCalendarFrame {...frame}>
    <div className="monthly-grid">
      {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map(day => <strong className="monthly-weekday" key={day}>{day}</strong>)}
      {days.map(({ date, titles, href }, index) => {
        const count = titles.length;
        const quantity = `${count} ${count === 1 ? singular : plural}`;
        return <Link key={date} href={href} prefetch={false} className="monthly-day"
          style={index === 0 ? { gridColumnStart: (month.range.gte.getUTCDay() + 6) % 7 + 1 } : undefined}
          aria-current={date === today ? "date" : undefined}
          aria-label={`${fullDate.format(fechaUTC(date)!)}, ${quantity}. Ver el día completo`}>
          <strong>{Number(date.slice(-2))}</strong>
          {count > 0 && <span className="monthly-count">{count}<span> {count === 1 ? singular : plural}</span></span>}
          {titles.slice(0, 2).map((name, i) => <span className="monthly-name" key={i}>{name}</span>)}
        </Link>;
      })}
    </div>
  </MonthCalendarFrame>;
}
