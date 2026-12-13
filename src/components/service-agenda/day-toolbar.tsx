import Link from "next/link";
import type { ReactNode } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { shiftDateKey } from "@/lib/operations/day-board";
import agenda from "./agenda.module.css";
import styles from "./day-toolbar.module.css";

export function DayToolbar({ path, date, today, filters = {}, children }: {
  path: string; date: string; today: string; filters?: Record<string, string>; children?: ReactNode;
}) {
  const tomorrow = shiftDateKey(today, 1);
  const href = (date: string) => path + "?" + new URLSearchParams({ date, ...filters });
  return <div className={styles.toolbar}>
    <nav className={agenda.periods} aria-label="Elegir el día">
      <Link href={href(shiftDateKey(date, -1))} aria-label="Día anterior">‹</Link>
      <Link href={href(today)} aria-current={date === today ? "date" : undefined}>Hoy</Link>
      <Link href={href(tomorrow)} aria-current={date === tomorrow ? "date" : undefined}>Mañana</Link>
      <Link href={href(shiftDateKey(date, 1))} aria-label="Día siguiente">›</Link>
    </nav>
    <form action={path} method="get" aria-label="Ir a una fecha">
      <TemporalField key={date} kind="date" name="date" defaultValue={date} aria-label="Fecha" required />
      {Object.entries(filters).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <button type="submit" className="ghost-button">Ver</button>
    </form>
    {children}
  </div>;
}
