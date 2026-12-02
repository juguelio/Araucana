import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { MonthlyCalendar } from "@/components/monthly-calendar/monthly-calendar";
import { ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { TripCalendarFilters } from "../calendar-filters";
import { loadSpecialTripsCalendar, readTripCalendarFilters, tripWeekQuery } from "../semana/data";
import { specialTripsPath as base } from "../view";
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
  const [calendar, vehicles] = await Promise.all([
    loadSpecialTripsCalendar(month.days, filters),
    prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
  ]);
  return <AdminShell title="Viajes especiales" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
    action={<div className="inline-actions"><Link className="ghost-button" href={`${base}/importar`}>Importar</Link>
      <Link className="button" href={`${base}/nuevo?fecha=${month.selected}`}>Nuevo viaje</Link></div>}>
    <SpecialTripsViewTabs active="mes" fecha={month.selected} />
    <TripCalendarFilters path={`${base}/mes`} clearHref={`${base}/mes?mes=${month.key}`} filters={filters} vehicles={vehicles}>
      <input type="hidden" name="mes" value={month.key} />
    </TripCalendarFilters>
    <MonthlyCalendar month={month} today={today} path={`${base}/mes`} filters={Object.fromEntries(tripWeekQuery(filters))}
      singular="viaje" plural="viajes" days={calendar.days.map(day => ({
        date: day.date, titles: day.cards.map(card => card.title), href: day.href!
      }))} />
  </AdminShell>;
}
