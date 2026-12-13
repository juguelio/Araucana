import type { Flight } from "@prisma/client";
import Link from "next/link";
import { cache } from "react";
import { motivoNoReservable } from "@/lib/airport/booking";
import { airportLocalDay } from "@/lib/airport/data-quality";
import { horarioVisibleDelVuelo } from "@/lib/airport/effective-time";
import { getAirportExtras } from "@/lib/airport/extras-settings";
import styles from "./reservar-vuelo.module.css";

const cortesDelDia = cache(() => getAirportExtras());

export async function ReservarVuelo({ flight, compact = false }: { flight: Flight; compact?: boolean }) {
  const date = airportLocalDay(flight.scheduledAt);
  const now = new Date();
  const { arrivalCutoffMinutes, departureCutoffMinutes } = await cortesDelDia();
  // El alta permite elegir un traslado privado aunque la combi compartida esté completa.
  const reason = motivoNoReservable(flight, null, now, arrivalCutoffMinutes, departureCutoffMinutes)
    ?? (date < airportLocalDay(now) ? "La fecha del vuelo ya pasó." : null);
  const query = new URLSearchParams({ servicio: "aeropuerto", date, sentido: flight.direction, vuelo: flight.id });
  const label = `Nueva reserva para ${flight.number} · ${date.split("-").reverse().join("/")} · ${horarioVisibleDelVuelo(flight)}`;
  const className = compact ? styles.plus : `button ${styles.action}`;
  const content = <><span aria-hidden="true">+</span>{!compact && " Nueva reserva"}</>;
  if (reason) return <button className={className} type="button" disabled title={reason} aria-label={label + ". " + reason}>{content}</button>;
  return <Link className={className} prefetch={false} href={`/admin/reservas/nueva?${query}`} title={label} aria-label={label}>
    {content}
  </Link>;
}
