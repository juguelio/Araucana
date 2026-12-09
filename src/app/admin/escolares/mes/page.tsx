import { CalendarEventLink } from "@/components/service-agenda/calendar-event-link";
import { AdminShell } from "@/components/admin-shell";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { ROTULO_DE_SERVICIOS } from "@/components/modulo/modulo";
import { tituloMes } from "@/components/service-agenda/calendar";
import { DriverMonth } from "@/components/service-agenda/driver-month";
import { MonthGrid } from "@/components/service-agenda/month-grid";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { etiquetaDeConcesion } from "@/lib/school-runs/kinds";
import { SchoolActions, SchoolControls } from "../agenda-controls";
import { groupByDriver, loadSchoolAgenda, vehicleName } from "../agenda-data";
import { base, schoolFilters, schoolHref, statuses, type SchoolParams } from "../view";
import agenda from "@/components/service-agenda/agenda.module.css";
import calendar from "@/components/service-agenda/month.module.css";
import styles from "../agenda.module.css";

export const metadata = { title: "Concesiones · Mes · La Araucana" };

export default async function ConcesionesMonthPage({ searchParams }: { searchParams: Promise<SchoolParams> }) {
  const user = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const today = argentinaDateKey();
  const month = calendarMonth(params.mes, today, params.fecha);
  const filters = { ...schoolFilters(params), vista: "todos" as const, fecha: null, referencia: null, pagina: 1 };
  const result = await loadSchoolAgenda(filters, today, month.range);
  const { days } = result;
  const dayHref = (fecha: string) => schoolHref(filters, { fecha }) + "#listado-del-dia";
  const label = tituloMes(month.range.gte);

  return <AdminShell title="Concesiones" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}
    notice={typeof params.aviso === "string" ? params.aviso : undefined}
    action={<SchoolActions date={month.selected} tipo={filters.tipo} />}>
    <div className={`${agenda.week} ${calendar.month} ${styles.screen}`}>
      <SchoolControls today={today} filters={filters} month={month} {...result} />
      {!filters.agrupar && <MonthGrid start={month.range.gte} label={label} today={today} singular="servicio" plural="servicios"
        days={month.days.map(date => ({
          date, href: dayHref(date),
          cards: (days.get(date) ?? []).map(({ run, estado, turno }) => ({
            id: run.id, title: run.routeName, hour: turno.etiqueta, statusKey: estado, href: base + "/" + run.id,
            detail: [turno.etiqueta, run.routeName, etiquetaDeConcesion(run.kind), statuses[estado]].join(" · ")
          }))
        }))} />}
      {filters.agrupar && days.size > 0 && <DriverMonth dates={month.days} today={today} drivers={groupByDriver(days)}
        monthLabel={`Mes por chofer · ${label}`} href={dayHref} singular="servicio" plural="servicios"
        renderService={({ run, turno, units, estado }) => {
          const missing = units.some(u => !u.vehicleId || !u.driverId);
          const info = [turno.etiqueta, ...units.filter(u => u.vehicleId).map(vehicleName)].join(" · ");
          return <div key={run.id} className={calendar.service} data-status={estado}>
            <CalendarEventLink href={base + "/" + run.id} name={run.routeName} title={[run.routeName, info, statuses[estado]].join(" · ")}>
              <strong>{run.routeName}</strong><span>{info}</span><span className="sr-only">{statuses[estado]}</span>
            </CalendarEventLink>
            {missing && <ServiceCrewButton kind="CONCESION" id={run.id} title={run.routeName} className={agenda.assign}
              trigger={units[0].vehicleId ? "Sin chofer asignado" : "Sin nave asignada"} />}
          </div>;
        }} />}
    </div>
  </AdminShell>;
}
