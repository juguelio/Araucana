import Link from "next/link";
import { formatShortCode } from "@/lib/booking/codes";
import styles from "./payment.module.css";

export function IncluirOtroTramo({ href, shortCode }: { href: string; shortCode: string }) {
  return (
    <Link className={styles.roundTrip} href={href}>
      <span><b>Incluir el otro tramo de ida y vuelta</b><small>Reserva {formatShortCode(shortCode)}</small></span>
      <span aria-hidden="true">→</span>
    </Link>
  );
}
