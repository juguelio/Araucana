import { DriverGroup } from "@/components/service-agenda/driver-group";
import Link from "next/link";
import { MenuFila } from "@/components/admin-list/menu-fila";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { AgendaDate } from "@/components/service-agenda/agenda-date";
import { etiquetaDeConcesion } from "@/lib/school-runs/kinds";
import { driverName, groupByDriver, vehicleName, type Service, type ServiceDays } from "./agenda-data";
import { base, schoolHref, statuses, type SchoolFilters } from "./view";
import agenda from "@/components/service-agenda/agenda.module.css";
import styles from "./agenda.module.css";

const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });
const count = (n: number) => `${n} ${n === 1 ? "servicio" : "servicios"}`;

function ServiceRow({ service, group }: { service: Service; group?: string }) {
  const { run, turno, units, estado, warnings } = service;
  const detail = base + "/" + run.id;
  const missing = units.some(unit => !unit.vehicleId || !unit.driverId);
  const assign = units.some(unit => !unit.vehicleId) ? "Sin nave asignada" : "Sin chofer asignado";
  return <div id={group ? `servicio-${run.id}-${group}` : `servicio-${run.id}`}
    className={`${agenda.trip} ${styles.row} cd-servicio`} data-status={estado} data-service={run.id}>
    <Link className={agenda.tripLink} href={detail} prefetch={false}>
      <span className={agenda.time}>{turno.minutos !== null ? <time dateTime={turno.clave}>{turno.etiqueta}</time> : <strong>{turno.etiqueta}</strong>}</span>
      <span className={agenda.route}>
        <strong>{run.routeName}</strong>
        <span className={agenda.description}>
          <span>{etiquetaDeConcesion(run.kind)}{run.companion ? " · Con " + run.companion : ""}</span>
          {run.notes && <small>{run.notes}</small>}
        </span>
      </span>
    </Link>
    <div className={styles.crew}>
      {units.map((unit, i) => <span key={i}>
        {unit.vehicle && <strong>{vehicleName(unit)}</strong>}
        {unit.driver && <span>{driverName(unit)}</span>}
      </span>)}
      {missing && <ServiceCrewButton kind="CONCESION" id={run.id} title={run.routeName}
        trigger={assign} className={styles.assign} />}
    </div>
    <div className={styles.options}>
      <MenuFila etiqueta={`${statuses[estado]} · Más opciones de ${run.routeName}`}
        trigger={<span className={styles.status}>{statuses[estado]}
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
        </span>}>
        <Link className="menu-fila-item" href={detail}>Ver ficha</Link>
        <Link className="menu-fila-item" href={detail + "/editar"}>Editar servicio</Link>
        <ServiceCrewButton kind="CONCESION" id={run.id} title={run.routeName}
          trigger={missing ? "Asignar nave y chofer" : "Cambiar nave y chofer"} className="menu-fila-item" />
      </MenuFila>
    </div>
    {(!!warnings.length || run.review?.trim()) && <ul className={styles.warnings}>
      {warnings.map((warning, index) => <li key={index}>
        <strong>{warning.seguro ? "Choque" : "Posible cruce"}</strong> · {warning.label} también figura en{" "}
        {warning.conId ? <Link href={base + "/" + warning.conId}>{warning.detalle}</Link> : warning.detalle}
      </li>)}
      {run.review?.trim() && <li><strong>Revisar</strong> · {run.review}</li>}
    </ul>}
  </div>;
}

function DayGroups({ days, today, filters, group }: { days: ServiceDays; today: string; filters: SchoolFilters; group?: string }) {
  return <div className={agenda.agenda}>
    {[...days].map(([date, services]) => <article key={date} data-date={date} className={agenda.day} aria-label={fullDate.format(new Date(date))}>
      <AgendaDate date={date} today={today} count={count(services.length)}
        href={filters.fecha ? undefined : schoolHref(filters, { fecha: date, pagina: 1 }) + "#listado-del-dia"} />
      <div className={agenda.trips}>
        {services.map(service => <ServiceRow key={service.run.id} service={service} group={group} />)}
      </div>
    </article>)}
  </div>;
}

export function SchoolAgenda({ days, today, filters }: { days: ServiceDays; today: string; filters: SchoolFilters }) {
  if (!days.size) return null;
  if (!filters.agrupar) return <DayGroups days={days} today={today} filters={filters} />;
  return groupByDriver(days).map(driver => (
    <DriverGroup key={driver.clave} name={driver.nombre} count={count(driver.total)} unassigned={driver.clave === "sin-chofer"}>
      <DayGroups days={driver.dias} today={today} filters={filters} group={driver.clave} />
    </DriverGroup>
  ));
}
