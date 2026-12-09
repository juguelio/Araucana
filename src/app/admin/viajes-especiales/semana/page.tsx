import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { diasDeSemana, fechaUTC, lunesDe } from "@/lib/school-runs/week";
import { specialTripsPath as base } from "../view";
import { SpecialTripsViewTabs } from "../view-tabs";
import { TripCalendarFilters } from "../calendar-filters";
import { TripDriverTable } from "../trip-driver-table";
import { TripWeekToolbar } from "./trip-week-toolbar";
import { TripAgenda } from "./trip-agenda";
import { loadSpecialTripsByDriver, loadSpecialTripsCalendar, readTripCalendarFilters, tripWeekQuery } from "./data";
import styles from "./week.module.css";

export const metadata = { title: "Viajes especiales · Calendario semanal · La Araucana" };

const weekRange = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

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
  const [calendar, drivers, vehicles] = await Promise.all([
    byDriver ? null : loadSpecialTripsCalendar(dates, filters),
    byDriver ? loadSpecialTripsByDriver(dates, filters) : null,
    prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
  ]);
  const query = tripWeekQuery(filters);
  const filterCount = query.size;
  if (byDriver) query.set("vista", "chofer");
  const clearHref = `${base}/semana?semana=${start}${byDriver ? "&vista=chofer" : ""}`;
  const range = weekRange.formatRange(fechaUTC(start)!, fechaUTC(dates[6])!);
  const days = calendar?.days.filter(day => day.cards.length > 0) ?? [];
  const driverDates = drivers ? dates.filter(date => drivers.some(driver => driver.dias.has(date))) : [];
  // Un viaje de varios días ocupa una fila por día, pero cuenta una sola vez en el resumen.
  const total = new Set(days.flatMap(day => day.cards.map(trip => trip.id))).size;
  const period = days.length > 1 ? `en ${days.length} días` : "esta semana";
  const summary = total ? `${total} ${total === 1 ? "viaje" : "viajes"} ${period}` : "";
  const weekQuery = query.toString();

  return (
    <AdminShell title="Viajes especiales" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
      notice={typeof params.notice === "string" ? params.notice : undefined}
      action={<Link className="button" href={`${base}/nuevo`}>Nuevo viaje</Link>}>
      <section className={styles.week} aria-label="Calendario de viajes especiales">
        <div className={styles.views}><SpecialTripsViewTabs active="calendario" /></div>
        <TripWeekToolbar key={weekQuery} start={start} today={today} range={range} query={weekQuery}
          filterCount={filterCount} summary={summary}>
          <TripCalendarFilters path={`${base}/semana`} clearHref={clearHref} filters={filters} vehicles={vehicles}>
            <input type="hidden" name="semana" value={start} />
            {byDriver && <input type="hidden" name="vista" value="chofer" />}
          </TripCalendarFilters>
        </TripWeekToolbar>
        {drivers && driverDates.length > 0 && <TripDriverTable dates={driverDates} today={today} drivers={drivers} />}
        {days.length > 0 && <TripAgenda days={days} today={today} />}
        {!days.length && !driverDates.length && (
          <div className={styles.empty} role="status">
            {filterCount ? <>
              <p>No hay viajes que coincidan con los filtros esta semana.</p>
              <Link href={clearHref}>Quitar filtros</Link>
            </> : <p>No hay viajes especiales esta semana.</p>}
          </div>
        )}
      </section>
    </AdminShell>
  );
}
