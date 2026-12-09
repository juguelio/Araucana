import Link from "next/link";
import { DriverWeekTable } from "@/components/weekly-calendar/driver-week-table";
import { statuses } from "@/lib/special-trips/data";
import type { loadSpecialTripsByDriver } from "./semana/data";
import { TripAssignmentButton } from "./semana/trip-assignment-button";
import { TripActions } from "./trip-actions";
import styles from "./semana/week.module.css";
import { specialTripsPath as base } from "./view";

export function TripDriverTable({ dates, today, drivers, monthLabel }: {
  dates: string[];
  today: string;
  drivers: Awaited<ReturnType<typeof loadSpecialTripsByDriver>>;
  monthLabel?: string;
}) {
  return (
    <DriverWeekTable dias={dates} hoy={today} label={monthLabel} choferes={drivers}
      hrefDia={(date) => `${base}/dia?fecha=${date}#listado-del-dia`}
      singular="viaje" plural="viajes" vacio={monthLabel ? "No hay viajes especiales este mes." : "No hay viajes especiales esta semana."}
      renderServicio={(trip, date) => !monthLabel ? (
        <div key={trip.id} className={`cn-chofer-servicio ${styles.driverTrip}`}>
          <Link href={`${base}/${trip.id}`} prefetch={false}>
            <strong>{trip.client}</strong>
            {!trip.needsVehicle && <span>{trip.hora && `${trip.hora} · `}{[...trip.vehicles].join(", ") || "Sin nave asignada"}</span>}
          </Link>
          {trip.needsVehicle && <TripAssignmentButton id={trip.id} client={trip.client} date={date} />}
          <TripActions id={trip.id} client={trip.client} status={trip.status}
            version={trip.updatedAt.toISOString()} cancellationReason={trip.cancellationReason} compact
            subtitle={[date.split("-").reverse().join("/"), trip.hora].filter(Boolean).join(" · ")} />
        </div>
      ) : (
        <Link key={trip.id} className="cn-chofer-servicio" href={`${base}/${trip.id}`}>
          <strong>{trip.client}</strong>
          <span>{trip.hora && `${trip.hora} · `}{[...trip.vehicles].join(", ") || "Sin nave asignada"}</span>
          <span>{statuses[trip.status as keyof typeof statuses] ?? trip.status}</span>
        </Link>
      )} />
  );
}
