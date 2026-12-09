import { CalendarEventLink } from "@/components/service-agenda/calendar-event-link";
import { statuses } from "@/lib/special-trips/data";
import { DriverMonth } from "@/components/service-agenda/driver-month";
import type { loadSpecialTripsByDriver } from "./semana/data";
import { TripAssignmentButton } from "./semana/trip-assignment-button";
import { specialTripsPath as base } from "./view";
import styles from "@/components/service-agenda/month.module.css";

export function TripDriverTable({ dates, today, drivers, monthLabel, query }: {
  dates: string[];
  today: string;
  drivers: Awaited<ReturnType<typeof loadSpecialTripsByDriver>>;
  monthLabel: string;
  query: string;
}) {
  const href = (date: string) => `${base}/dia?fecha=${date}&${query}#listado-del-dia`;
  return <DriverMonth dates={dates} today={today} drivers={drivers} monthLabel={monthLabel} href={href}
    singular="viaje" plural="viajes" renderService={(trip, date) => {
      const estado = statuses[trip.status as keyof typeof statuses] ?? trip.status;
      const vehicles = [...trip.vehicles];
      const fleet = vehicles.length ? `${vehicles.length === 1 ? "Nave" : "Naves"} ${vehicles.join(", ")}` : "Sin nave asignada";
      const info = [trip.hora, !trip.needsVehicle && fleet].filter(Boolean).join(" · ");
      return <div key={trip.id} className={styles.service} data-status={trip.status}>
        <CalendarEventLink href={`${base}/${trip.id}`} name={trip.client}
          title={[trip.client, trip.hora, fleet, estado].filter(Boolean).join(" · ")}>
          <strong>{trip.client}</strong>
          {info && <span>{info}</span>}
          <span className="sr-only">{estado}</span>
        </CalendarEventLink>
        {trip.needsVehicle && <TripAssignmentButton id={trip.id} client={trip.client} date={date} />}
      </div>;
    }} />;
}
