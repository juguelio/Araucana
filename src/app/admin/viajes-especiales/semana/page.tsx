import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { TripDriverTable } from "../trip-driver-table";
import { BarraDeSemana, ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { WeeklyCalendar } from "@/components/weekly-calendar/weekly-calendar";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { diasDeSemana, etiquetaDeSemana, lunesDe, sumarDias } from "@/lib/school-runs/week";
import { specialTripsPath as base } from "../view";
import { SpecialTripsViewTabs } from "../view-tabs";
import { TripCalendarFilters } from "../calendar-filters";
import { TripCalendarDate } from "./trip-calendar-date";
import { loadSpecialTripsByDriver, loadSpecialTripsWeek, readTripCalendarFilters, tripWeekQuery } from "./data";
import "../listado.css";

export const metadata = { title: "Viajes especiales · Calendario semanal · La Araucana" };

export default async function SpecialTripsWeekPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const filters = readTripCalendarFilters((key) => params[key]);
  const today = argentinaDateKey();
  const start = calendarWeekStart(params.semana) ?? lunesDe(today);
  const dates = diasDeSemana(start);
  const byDriver = params.vista === "chofer";
  const [initial, drivers, vehicles] = await Promise.all([
    byDriver ? null : loadSpecialTripsWeek(start, filters),
    byDriver ? loadSpecialTripsByDriver(dates, filters) : null,
    prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
  ]);
  const query = tripWeekQuery(filters);
  const suffix = query.size ? `?${query}` : "";
  const driverWeekHref = (week: string) => `${base}/semana?semana=${week}&vista=chofer${query.size ? `&${query}` : ""}`;

  return (
    <AdminShell title="Viajes especiales" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
      action={<Link className="button" href={`${base}/nuevo`}>Nuevo viaje</Link>}>
      <SpecialTripsViewTabs active="calendario" />
      <TripCalendarFilters path={`${base}/semana`} clearHref={`${base}/semana?semana=${start}${byDriver ? "&vista=chofer" : ""}`}
        filters={filters} vehicles={vehicles}>
        <TripCalendarDate start={start} />
        {byDriver && <input type="hidden" name="vista" value="chofer" />}
      </TripCalendarFilters>
      {drivers && <>
        <BarraDeSemana accion={`${base}/semana`} lunes={start} rango={etiquetaDeSemana(start)}
          anterior={driverWeekHref(sumarDias(start, -7))} siguiente={driverWeekHref(sumarDias(start, 7))}
          estaSemana={start === lunesDe(today) ? null : driverWeekHref(lunesDe(today))}
          ocultos={{ ...Object.fromEntries(query), vista: "chofer" }} />
        <TripDriverTable dates={dates} today={today} drivers={drivers} />
      </>}
      {initial && <>
        <WeeklyCalendar compact key={`${start}${suffix}`} start={start} today={today} initial={initial} dataUrl={`${base}/semana/datos${suffix}`}
          label="Calendario de viajes especiales" singular="viaje" plural="viajes" empty="Sin viajes" />
      </>}
    </AdminShell>
  );
}
