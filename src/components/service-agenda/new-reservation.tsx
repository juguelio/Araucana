import Link from "next/link";
import styles from "./new-reservation.module.css";

export type ReservationContext = {
  service?: "regular" | "aeropuerto" | "especial";
  date?: string | null;
};

export function NewReservation({ service, date }: ReservationContext) {
  const query = new URLSearchParams();
  if (service) query.set("servicio", service);
  if (date) query.set("date", date);
  return <Link href={`/admin/reservas/nueva${query.size ? "?" + query : ""}`} className={styles.add}
    prefetch={false} aria-label="Nueva reserva" title="Nueva reserva">
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      <path d="M12 4v16M4 12h16" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  </Link>;
}
