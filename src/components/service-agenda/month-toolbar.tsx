"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import styles from "./month.module.css";

export function MonthToolbar({ path, month, label, previous, next, current, query, filterCount, showFilters, children, action }: {
  path: string; month: string; label: string; previous: string; next: string; current: string; query: string;
  filterCount: number; showFilters: boolean; children?: ReactNode; action?: ReactNode;
}) {
  const router = useRouter();
  const filterId = useId();
  const [open, setOpen] = useState(showFilters);
  const href = (key: string) => `${path}?mes=${key}${query ? "&" + query : ""}`;

  return <>
    <div className={styles.toolbar}>
      <nav className={styles.navigation} aria-label="Navegación mensual">
        <Link href={href(previous)} aria-label="Mes anterior" scroll={false}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4-6 6 6 6" /></svg>
        </Link>
        <h2><TemporalField kind="month" aria-label="Elegir mes" pickerLabel={label} value={month}
          onValueChange={key => { if (key && key !== month) router.push(href(key), { scroll: false }); }} /></h2>
        <Link href={href(next)} aria-label="Mes siguiente" scroll={false}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 4 6 6-6 6" /></svg>
        </Link>
      </nav>
      {current !== month && <Link href={href(current)} className={styles.current} scroll={false}>Este mes</Link>}
      <div className={styles.toolbarActions}>
        {children && <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={filterId} aria-label="Filtros"
          onClick={() => setOpen(value => !value)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 7h4m4 0h10M3 17h10m4 0h4" /><circle cx="9" cy="7" r="2" /><circle cx="15" cy="17" r="2" />
          </svg>
          <span>Filtros</span>{filterCount > 0 && <strong>{filterCount}</strong>}
        </button>}
        {action}
      </div>
    </div>
    {children && <div id={filterId} hidden={!open} className={styles.filters}>{children}</div>}
  </>;
}
