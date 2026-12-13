import type { Flight } from "@prisma/client";
import { cache } from "react";
import { motivoNoReservable } from "@/lib/airport/booking";
import { airportLocalDay } from "@/lib/airport/data-quality";
import { horarioVisibleDelVuelo } from "@/lib/airport/effective-time";
import { getAirportExtras } from "@/lib/airport/extras-settings";
import { ReservationPlus } from "@/components/service-agenda/reservation-plus";

const cortesDelDia = cache(() => getAirportExtras());

export async function reservaDeVuelo(flight: Flight) {
  const date = airportLocalDay(flight.scheduledAt);
  const now = new Date();
  const { arrivalCutoffMinutes, departureCutoffMinutes } = await cortesDelDia();
  // El alta permite elegir un traslado privado aunque la combi compartida esté completa.
  const reason = motivoNoReservable(flight, null, now, arrivalCutoffMinutes, departureCutoffMinutes)
    ?? (date < airportLocalDay(now) ? "La fecha del vuelo ya pasó." : null);
  const query = new URLSearchParams({ servicio: "aeropuerto", date, sentido: flight.direction, vuelo: flight.id });
  const label = `Nueva reserva para ${flight.number} · ${date.split("-").reverse().join("/")} · ${horarioVisibleDelVuelo(flight)}`;
  return { href: `/admin/reservas/nueva?${query}`, label, disabledReason: reason };
}

export async function ReservarVuelo({ flight }: { flight: Flight }) {
  return <ReservationPlus {...await reservaDeVuelo(flight)} />;
}
