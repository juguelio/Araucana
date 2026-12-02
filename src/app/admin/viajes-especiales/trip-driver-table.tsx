import Link from "next/link";
import { DriverWeekTable } from "@/components/weekly-calendar/driver-week-table";
import { statuses } from "@/lib/special-trips/data";
import type { loadSpecialTripsByDriver } from "./semana/data";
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
      renderServicio={(trip) => (
        <Link key={trip.id} className="cn-chofer-servicio" href={`${base}/${trip.id}`}>
          <strong>{trip.client}</strong>
          <span>{trip.hora && `${trip.hora} · `}{[...trip.vehicles].join(", ") || "Sin nave asignada"}</span>
          <span>{statuses[trip.status as keyof typeof statuses] ?? trip.status}</span>
        </Link>
      )} />
  );
}
