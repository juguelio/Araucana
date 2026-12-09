import Link from "next/link";
import { listPeriods, type ListPeriod } from "@/lib/admin/list-period";
import styles from "./agenda.module.css";

export function ListPeriods({ active, href, counts, allLabel }: {
  active: string | null;
  href: (period: ListPeriod) => string;
  counts?: Partial<Record<ListPeriod, number>>;
  allLabel?: string;
}) {
  return <nav className={styles.periods} aria-label="Período del listado">
    {(Object.keys(listPeriods) as ListPeriod[]).map(period => (
      <Link key={period} href={href(period)} prefetch={false} aria-current={active === period ? "page" : undefined}>
        {period === "pasados" && <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 5v5h5M3.3 10a9 9 0 1 1 1.6 7.5M12 7v5l3 2" />
        </svg>}
        {period === "todos" && allLabel ? allLabel : listPeriods[period]}
        {counts?.[period] !== undefined && <small>{counts[period]}</small>}
      </Link>
    ))}
  </nav>;
}
