import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { DriverWeekTable } from "@/components/weekly-calendar/driver-week-table";
import { BarraDeSemana, ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { WeeklyCalendar } from "@/components/weekly-calendar/weekly-calendar";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { diasDeSemana, etiquetaDeSemana, lunesDe, sumarDias } from "@/lib/school-runs/week";
import { statuses } from "@/lib/special-trips/data";
import { specialTripsPath as base } from "../view";
import { SpecialTripsViewTabs } from "../view-tabs";
import { TripCalendarDate, TripWeekGrouping } from "./trip-calendar-date";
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
  const byDriver = params.vista === "chofer";
  const [initial, drivers, vehicles] = await Promise.all([
    byDriver ? null : loadSpecialTripsWeek(start, filters),
    byDriver ? loadSpecialTripsByDriver(start, filters) : null,
    prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })
  ]);
  const query = tripWeekQuery(filters);
  const suffix = query.size ? `?${query}` : "";
  const driverWeekHref = (week: string) => `${base}/semana?semana=${week}&vista=chofer${query.size ? `&${query}` : ""}`;
  const grouping = <TripWeekGrouping start={start} byDriver={byDriver} filters={query.toString()} />;

  return (
    <AdminShell title="Viajes especiales" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
      action={<div className="inline-actions">
        <Link className="ghost-button" href={`${base}/importar`}>Importar</Link>
        <Link className="button" href={`${base}/nuevo`}>Nuevo viaje</Link>
      </div>}>
      <SpecialTripsViewTabs active="calendario" />
      <form action={`${base}/semana`} className="admin-form-grid plain-card admin-section">
        <TripCalendarDate start={start} />
        {byDriver && <input type="hidden" name="vista" value="chofer" />}
        <label>Cliente, destino o contacto<input name="q" type="search" defaultValue={filters.q} placeholder="Buscar…" /></label>
        <label>Estado<select name="estado" defaultValue={filters.status}>
          <option value="">Todos</option>
          {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Nave<select name="nave" defaultValue={filters.vehicleId}>
          <option value="">Todas</option>
          {vehicles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <div className="inline-actions">
          <button className="ghost-button" type="submit">Filtrar</button>
          {query.size > 0 && <Link href={`${base}/semana?semana=${start}${byDriver ? "&vista=chofer" : ""}`}>Limpiar filtros</Link>}
        </div>
      </form>
      {drivers && <>
        <BarraDeSemana accion={`${base}/semana`} lunes={start} rango={etiquetaDeSemana(start)}
          anterior={driverWeekHref(sumarDias(start, -7))} siguiente={driverWeekHref(sumarDias(start, 7))}
          estaSemana={start === lunesDe(today) ? null : driverWeekHref(lunesDe(today))}
          ocultos={{ ...Object.fromEntries(query), vista: "chofer" }}>{grouping}</BarraDeSemana>
        <DriverWeekTable dias={diasDeSemana(start)} hoy={today} choferes={drivers}
          hrefDia={(date) => `${base}/dia?fecha=${date}#listado-del-dia`}
          singular="viaje" plural="viajes" vacio="No hay viajes especiales esta semana."
          renderServicio={(trip) => (
            <Link key={trip.id} className="cn-chofer-servicio" href={`${base}/${trip.id}`}>
              <strong>{trip.client}</strong>
              <span>{trip.hora && `${trip.hora} · `}{[...trip.vehicles].join(", ") || "Sin nave asignada"}</span>
              <span>{statuses[trip.status as keyof typeof statuses] ?? trip.status}</span>
            </Link>
          )} />
      </>}
      {initial && <>
        {grouping}
        <WeeklyCalendar compact key={`${start}${suffix}`} start={start} today={today} initial={initial} dataUrl={`${base}/semana/datos${suffix}`}
          label="Calendario de viajes especiales" singular="viaje" plural="viajes" empty="Sin viajes" />
      </>}
    </AdminShell>
  );
}
