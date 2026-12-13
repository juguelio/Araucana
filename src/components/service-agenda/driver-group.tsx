import type { ReactNode } from "react";
import styles from "./agenda.module.css";

export function DriverGroup({ name, count, unassigned, action, children }: {
  name: string; count: string; unassigned: boolean; action?: ReactNode; children: ReactNode;
}) {
  return <details className={styles.driver} open aria-label={name} data-unassigned={unassigned || undefined}>
    <summary>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="7" r="4" /><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2" />
      </svg>
      <strong>{name}</strong>
      <span>{count}</span>
      {action}
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" /></svg>
    </summary>
    {children}
  </details>;
}
