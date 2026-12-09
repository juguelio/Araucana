import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { MonthCalendarFrame, MonthlyCalendar } from "@/components/monthly-calendar/monthly-calendar";
import { ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { TripDriverTable } from "../trip-driver-table";
import { TripCalendarFilters } from "../calendar-filters";
import { loadSpecialTripsByDriver, loadSpecialTripsCalendar, readTripCalendarFilters, tripWeekQuery } from "../semana/data";
import { porChofer, specialTripsPath as base } from "../view";
import { SpecialTripsViewTabs } from "../view-tabs";

export const metadata = { title: "Viajes especiales · Mes · La Araucana" };

export default async function SpecialTripsMonthPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const today = argentinaDateKey();
  const month = calendarMonth(params.mes, today, params.fecha);
  const filters = readTripCalendarFilters(key => params[key]);
  const byDriver = porChofer(params);
  const frame = { month, today, path: `${base}/mes`, filters: {
    ...Object.fromEntries(tripWeekQuery(filters)), ...(byDriver ? { vista: "chofer" } : {})
  } } as const;
  const [calendar, drivers, vehicles] = await Promise.all([
    byDriver ? null : loadSpecialTripsCalendar(month.days, filters),
    byDriver ? loadSpecialTripsByDriver(month.days, filters) : null,
    prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
  ]);
  return <AdminShell title="Viajes especiales" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
    action={<Link className="button" href={`${base}/nuevo?fecha=${month.selected}`}>Nuevo viaje</Link>}>
    <SpecialTripsViewTabs active="mes" fecha={month.selected} params={params} />
    <TripCalendarFilters path={`${base}/mes`} clearHref={`${base}/mes?mes=${month.key}${byDriver ? "&vista=chofer" : ""}`} filters={filters} vehicles={vehicles}>
      {byDriver && <input type="hidden" name="vista" value="chofer" />}
      <input type="hidden" name="mes" value={month.key} />
    </TripCalendarFilters>
    {drivers && <MonthCalendarFrame {...frame}>
      <TripDriverTable dates={month.days} today={today} drivers={drivers} monthLabel={`Mes por chofer · ${month.key}`} />
    </MonthCalendarFrame>}
    {calendar && <MonthlyCalendar {...frame}
      singular="viaje" plural="viajes" days={calendar.days.map(day => ({
        date: day.date, titles: day.cards.map(card => card.title), href: day.href!
      }))} />}
  </AdminShell>;
}
