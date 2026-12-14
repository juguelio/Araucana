import { CalendarEventLink } from "@/components/service-agenda/calendar-event-link";
import { statuses } from "@/lib/special-trips/data";
import { DriverMonth } from "@/components/service-agenda/driver-month";
import { PlanSummary } from "@/components/service-agenda/plan-summary";
import type { loadSpecialTripsByDriver } from "./semana/data";
import { TripAssignmentButton } from "./semana/trip-assignment-button";
import { agendaHref, specialTripsPath as base } from "./view";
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
    singular="viaje" plural="viajes" alwaysShow={trip => Boolean(trip.plan)} renderService={(trip, date) => {
      const estado = statuses[trip.status as keyof typeof statuses] ?? trip.status;
      const vehicles = [...trip.vehicles];
      const fleet = vehicles.length ? `${vehicles.length === 1 ? "Nave" : "Naves"} ${vehicles.join(", ")}` : "Sin nave asignada";
      const info = [trip.hora, !trip.plan && !trip.needsVehicle && fleet].filter(Boolean).join(" · ");
      return <div key={trip.id} className={styles.service} data-status={trip.status}>
        <CalendarEventLink href={agendaHref(trip)} name={trip.client}
          detailHref={trip.reservationCode ? null : trip.plan && `${base}/${trip.id}/detalle?fecha=${date}`}
          title={[trip.client, trip.hora, trip.plan && (trip.plan.places.join(" → ") || "Ubicación pendiente"),
            fleet, trip.plan?.vehicles.filter(label => !trip.vehicles.has(label)).join(", "), estado].filter(Boolean).join(" · ")}>
          <strong>{trip.client}</strong>
          {info && <span>{info}</span>}
          {trip.plan && <PlanSummary plan={trip.plan} hideUnassigned={trip.needsVehicle} />}
          <span className="sr-only">{estado}</span>
        </CalendarEventLink>
        {trip.needsVehicle && <TripAssignmentButton id={trip.id} client={trip.client} date={date} />}
      </div>;
    }} />;
}
