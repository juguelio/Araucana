"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";
import { lunesDe, sumarDias } from "@/lib/school-runs/week";
import { specialTripsPath as base } from "../view";
import styles from "./week.module.css";

export function TripWeekToolbar({ start, today, range, query, filterCount, summary, children }: {
  start: string;
  today: string;
  range: string;
  query: string;
  filterCount: number;
  summary: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const filterId = useId();
  const [expanded, setExpanded] = useState(filterCount > 0);
  const currentWeek = lunesDe(today);
  const href = (week: string) => `${base}/semana?semana=${week}${query ? `&${query}` : ""}`;

  return <>
    <div className={styles.toolbar}>
      <nav aria-label="Navegación del calendario" className={styles.navigation}>
        <Link aria-label="Semana anterior" href={href(sumarDias(start, -7))} scroll={false}>‹</Link>
        <TemporalField kind="date" pickerLabel={range} aria-label="Semana" value={start} onValueChange={value => {
          const week = calendarWeekStart(value);
          if (week && week !== start) router.push(href(week), { scroll: false });
        }} />
        <Link aria-label="Semana siguiente" href={href(sumarDias(start, 7))} scroll={false}>›</Link>
      </nav>
      {start !== currentWeek && <Link className={styles.current} href={href(currentWeek)} scroll={false}>Esta semana</Link>}
      {summary && <span className={styles.summary}>{summary}</span>}
      <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={filterId}
        onClick={() => setExpanded(open => !open)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M3 7h4m4 0h10M3 17h10m4 0h4" /><circle cx="9" cy="7" r="2" /><circle cx="15" cy="17" r="2" />
        </svg>
        Filtros{filterCount > 0 && <span>{filterCount}</span>}
      </button>
    </div>
    <div id={filterId} hidden={!expanded} className={styles.filters}>{children}</div>
  </>;
}
