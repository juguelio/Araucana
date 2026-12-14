import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { TripDriverTable } from "../trip-driver-table";
import { TripCalendarFilters } from "../calendar-filters";
import { loadSpecialTripsByDriver, loadSpecialTripsCalendar, readTripCalendarFilters, tripWeekQuery } from "../semana/data";
import { porChofer, agendaHref, specialTripsPath as base, type TripParams } from "../view";
import { SpecialTripsViewTabs } from "../view-tabs";
import { estadosMes, resumenMes, ordenarSalidas } from "./calendar";
import { tituloMes } from "@/components/service-agenda/calendar";
import { MonthToolbar } from "@/components/service-agenda/month-toolbar";
import { MonthGrid } from "@/components/service-agenda/month-grid";
import agenda from "@/components/service-agenda/agenda.module.css";
import styles from "@/components/service-agenda/month.module.css";

export const metadata = { title: "Viajes especiales · Mes · La Araucana" };

export default async function SpecialTripsMonthPage({ searchParams }: { searchParams: Promise<TripParams> }) {
  const user = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const today = argentinaDateKey();
  const month = calendarMonth(params.mes, today, params.fecha);
  const filters = readTripCalendarFilters(key => params[key]);
  const byDriver = porChofer(params);
  const query = tripWeekQuery(filters);
  const filterCount = query.size;
  if (byDriver) query.set("vista", "chofer");
  const path = `${base}/mes`;
  const clear = `${path}?mes=${month.key}${byDriver ? "&vista=chofer" : ""}`;
  const [calendar, drivers, vehicles] = await Promise.all([
    byDriver ? null : loadSpecialTripsCalendar(month.days, filters),
    byDriver ? loadSpecialTripsByDriver(month.days, filters) : null,
    prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
  ]);
  const label = tituloMes(month.range.gte);
  const summary = resumenMes(drivers
    ? drivers.flatMap(driver => [...driver.dias])
    : (calendar?.days ?? []).map(day => [day.date, day.cards.map(trip => ({ id: trip.id, status: trip.statusKey }))] as const));

  return <AdminShell reservationContext={{ service: "especial", date: month.selected }} title="Viajes especiales" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
    notice={typeof params.notice === "string" ? params.notice : undefined}>
    <div className={`${agenda.week} ${styles.month}`}>
      <SpecialTripsViewTabs active="mes" fecha={month.selected} params={params} />
      <MonthToolbar path={path} key={query.toString()} month={month.key} previous={month.previous} next={month.next}
        label={label} current={today.slice(0, 7)} query={query.toString()} filterCount={filterCount}
        showFilters={Boolean(filters.q || filters.vehicleId)}>
        <TripCalendarFilters path={path} clearHref={clear} filters={filters} vehicles={vehicles}>
          {byDriver && <input type="hidden" name="vista" value="chofer" />}
          <input type="hidden" name="mes" value={month.key} />
        </TripCalendarFilters>
      </MonthToolbar>
      <div className={styles.overview}>
        <div className={styles.totals} aria-live="polite">
          <strong>{summary.total} {summary.total === 1 ? "viaje" : "viajes"}</strong>
          {summary.dias > 0 && <span>en {summary.dias} {summary.dias === 1 ? "día" : "días"}</span>}
        </div>
        <nav className={styles.legend} aria-label="Filtrar por estado">
          {Object.entries(estadosMes).map(([status, name]) => {
            const selected = filters.status === status;
            const url = new URLSearchParams({ mes: month.key, ...Object.fromEntries(query) });
            if (selected) url.delete("estado");
            else url.set("estado", status);
            return <Link key={status} href={`${path}?${url}`} data-status={status} scroll={false} prefetch={false}
              aria-current={selected ? "true" : undefined} title={selected ? "Quitar filtro de estado" : `Ver ${name.toLowerCase()}`}>
              <i className={styles.dot} />{name}
              {(!filters.status || selected) && <b>{summary.porEstado.get(status) ?? 0}</b>}
              {selected && <span aria-hidden="true">×</span>}
            </Link>;
          })}
        </nav>
      </div>
      {!summary.total && <div role="status" className={styles.empty}>
        {filterCount ? <>No hay viajes con esos filtros. <Link href={clear}>Limpiar filtros</Link></> : "No hay viajes especiales este mes."}
      </div>}
      {calendar && <MonthGrid start={month.range.gte} today={today} label={label} singular="viaje" plural="viajes"
        days={calendar.days.map(day => ({ ...day, cards: ordenarSalidas(day.cards).map(trip => ({
          ...trip, href: agendaHref(trip),
          detailHref: trip.reservationCode ? null : trip.plan && `${base}/${trip.id}/detalle?fecha=${day.date}`,
          detail: [trip.hour, trip.title, trip.progress, trip.stage,
            trip.plan ? trip.plan.places.join(" → ") || "Ubicación pendiente" : trip.destination,
            trip.plan && (trip.plan.vehicles.join(", ") || "Sin nave asignada"), trip.status.label].filter(Boolean).join(" · ")
        })) }))} />}
      {drivers && drivers.length > 0 && <TripDriverTable dates={month.days} today={today} drivers={drivers}
        query={query.toString()} monthLabel={`Mes por chofer · ${label}`} />}
    </div>
  </AdminShell>;
}
