import Link from "next/link";
import { MenuFila } from "@/components/admin-list/menu-fila";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { textoDeAsignar } from "@/components/modulo/modulo";
import { AgendaDate } from "@/components/service-agenda/agenda-date";
import { tituloMes } from "@/components/service-agenda/calendar";
import { CalendarEventLink } from "@/components/service-agenda/calendar-event-link";
import { DriverGroup } from "@/components/service-agenda/driver-group";
import { DriverMonth } from "@/components/service-agenda/driver-month";
import { ReservationPlus } from "@/components/service-agenda/reservation-plus";
import { MonthGrid } from "@/components/service-agenda/month-grid";
import { fullDate } from "@/lib/admin/calendar-event";
import type { calendarMonth } from "@/lib/admin/monthly-calendar";
import { assignmentLabel, groupByDriver, type Departure, type DepartureDays } from "./agenda-data";
import { clock, departureCount, departureLinks, publicHref, shortRoute, type PublicFilters } from "./view";
import agenda from "@/components/service-agenda/agenda.module.css";
import calendar from "@/components/service-agenda/month.module.css";
import styles from "./agenda.module.css";

type Props = { days: DepartureDays; filters: PublicFilters; today: string; admin: boolean };
const dayLink = (filters: PublicFilters, fecha: string) => publicHref(filters, { fecha, pagina: 1 }) + "#listado-del-dia";

function occupancy(row: Departure) {
  if (row.capacidad) return row.ocupados + " de " + row.capacidad + " ocupados";
  return (row.ocupados ? row.ocupados + (row.ocupados === 1 ? " pasajero · " : " pasajeros · ") : "") + "Cupo por definir";
}

const departureTitle = (row: Departure) => [row.hora, row.recorrido, row.estadoLabel, occupancy(row)].join(" · ");

function event(row: Departure, date: string, admin: boolean) {
  const { href, detailHref } = departureLinks(row, date, admin);
  return {
    id: row.id, title: shortRoute(row), hour: row.hora, statusKey: row.estado, href, detailHref,
    detail: departureTitle(row)
  };
}

function DepartureRow({ row, date, today, admin, inMonth }: {
  row: Departure; date: string; today: string; admin: boolean; inMonth?: boolean;
}) {
  const { href, detailHref, route, record, sale, sheet } = departureLinks(row, date, admin);
  const canAssign = admin && date >= today && row.estado !== "DEPARTED" && row.estado !== "CANCELLED";
  const missing = assignmentLabel(row);
  const trigger = canAssign && missing && <ServiceCrewButton kind="RUTA" id={row.id} title={row.recorrido}
    trigger={missing} className={agenda.assign} />;
  const title = departureTitle(row);
  if (inMonth) return <div className={calendar.service} data-status={row.estado}>
    <CalendarEventLink href={href} detailHref={detailHref} title={title} name={row.recorrido}>
      <strong>{shortRoute(row)}</strong>
      <span>{[row.hora, ...row.units.filter(u => u.vehicleId).map(u => u.vehicleName)].join(" · ")}</span>
      <span>{occupancy(row)}</span>
    </CalendarEventLink>
    {trigger}
  </div>;

  return <div className={`${agenda.trip} ${styles.row}`} data-status={row.estado} data-schedule={row.id}>
    <CalendarEventLink className={agenda.tripLink} href={href} detailHref={detailHref} name={row.recorrido} title={title}>
      <span className={agenda.time}><time dateTime={row.salidaAt.toISOString()}>{row.hora}</time>
        <small>Llega {clock.format(row.llegadaAt)}</small>
      </span>
      <span className={agenda.route}>
        <strong>{row.recorrido}</strong>
        <span className={agenda.description}>
          <span className={styles.seats}>{occupancy(row)}
            {row.capacidad > 0 && <>
              <span className={styles.meter} aria-hidden="true"><i style={{ width: Math.min(100, row.ocupados * 100 / row.capacidad) + "%" }} /></span>
              {row.estado !== "CANCELLED" && <span>· {row.libres} {row.libres === 1 ? "libre" : "libres"}</span>}
            </>}
          </span>
        </span>
      </span>
    </CalendarEventLink>
    <div className={styles.crew}>
      {row.units.map((unit, i) => <span key={unit.vehicleId ?? i}>
        {unit.vehicleId && (admin ? <Link href={"/admin/naves/" + unit.vehicleId} prefetch={false}>
          <strong>{unit.vehicleName}</strong>{unit.vehicleId === row.vehicleId && row.patente && <small> · {row.patente}</small>}
        </Link> : <strong>{unit.vehicleName}{unit.vehicleId === row.vehicleId && row.patente ? " · " + row.patente : ""}</strong>)}
        {unit.driverId && <Link href={"/admin/choferes/" + unit.driverId} prefetch={false}>{unit.driverName}</Link>}
      </span>)}
      {trigger || (missing && <span>{missing}</span>)}
    </div>
    <div className={styles.options}>
      <MenuFila etiqueta={row.estadoLabel + " · Más opciones de " + row.recorrido}
        trigger={<span className={styles.status}>{row.estadoLabel}
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
        </span>}>
        {admin && <Link className="menu-fila-item" href={record}>Ver ficha</Link>}
        {admin && <Link className="menu-fila-item" href={record + "/editar"}>Editar salida</Link>}
        {canAssign && <ServiceCrewButton kind="RUTA" id={row.id} title={row.recorrido}
          trigger={textoDeAsignar(!missing)} className="menu-fila-item" />}
        {sale && <Link className="menu-fila-item" href={sale}>Vender pasaje</Link>}
        <Link className="menu-fila-item" href={sheet}>Hoja del chofer</Link>
        {admin && <Link className="menu-fila-item" href={route}>Ver ruta</Link>}
      </MenuFila>
    </div>
    <div className={styles.sale}>
      {sale ? <ReservationPlus href={sale} label={`Vender pasaje · ${row.recorrido} · ${row.hora}`} /> :
        <span>{row.vendible && !row.libres ? "Completa" : "Venta cerrada"}</span>}
    </div>
  </div>;
}

function DayGroups({ days, filters, today, admin }: Props) {
  return <div className={agenda.agenda}>
    {[...days].map(([date, rows]) => <article key={date} data-date={date} className={agenda.day} aria-label={fullDate.format(new Date(date))}>
      <AgendaDate date={date} today={today} count={departureCount(rows.length)}
        href={filters.fecha ? undefined : dayLink(filters, date)} />
      <div className={agenda.trips}>
        {rows.map(row => <DepartureRow key={row.id} row={row} admin={admin} date={date} today={today} />)}
      </div>
    </article>)}
  </div>;
}

export function PublicAgenda(props: Props) {
  if (!props.days.size) return null;
  return <div role="region" aria-label={props.filters.fecha ? "Salidas del día" : "Salidas del listado"}>
    {!props.filters.agrupar ? <DayGroups {...props} /> : groupByDriver(props.days).map(driver => (
      <DriverGroup key={driver.clave} name={driver.nombre} count={departureCount(driver.total)} unassigned={driver.clave === "sin-chofer"}>
        <DayGroups {...props} days={driver.dias} />
      </DriverGroup>
    ))}
  </div>;
}

export function PublicMonth({ days, filters, month, today, admin }: Props & { month: ReturnType<typeof calendarMonth> }) {
  const label = tituloMes(month.range.gte);
  const href = (date: string) => dayLink(filters, date);
  if (filters.agrupar) return days.size > 0 && <DriverMonth dates={month.days} today={today} drivers={groupByDriver(days)}
    monthLabel={"Mes por chofer · " + label} href={href} singular="salida" plural="salidas"
    renderService={(row, date) => <DepartureRow key={row.id} row={row} date={date} today={today} admin={admin} inMonth />} />;
  return <MonthGrid start={month.range.gte} label={label} today={today} singular="salida" plural="salidas"
    days={month.days.map(date => ({
      date, href: href(date), cards: (days.get(date) ?? []).map(row => event(row, date, admin))
    }))} />;
}
