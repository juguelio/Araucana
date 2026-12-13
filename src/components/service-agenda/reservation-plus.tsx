import Link from "next/link";
import styles from "./reservation-plus.module.css";

export function ReservationPlus({ href, label, disabledReason, onNavigate }: {
  href: string; label: string; disabledReason?: string | null; onNavigate?: () => void;
}) {
  const content = <span aria-hidden="true">+</span>;
  if (disabledReason) return <button className={styles.plus} type="button" disabled
    title={disabledReason} aria-label={label + ". " + disabledReason}>{content}</button>;
  return <Link data-reservation-plus="" className={styles.plus} prefetch={false} href={href} title={label} aria-label={label} onNavigate={onNavigate}>
    {content}
  </Link>;
}
