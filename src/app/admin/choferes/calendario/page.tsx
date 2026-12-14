import { TemporalField } from "@/components/temporal/temporal-field";
import Link from "next/link";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentDriverManagerOrRedirect } from "@/lib/auth/admin";
import { roleCanAccess } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import { absenceDate, absenceLabel, absenceRange } from "@/lib/driver/absences";
import { cargarServiciosPorDia } from "@/lib/driver/cargar-servicios-del-dia";
import { ETIQUETA_AREA } from "@/lib/driver/tablero-choferes";
import { tituloDeNave } from "@/lib/fleet/titulo-de-nave";
import { localDateKey, shiftDateKey } from "@/lib/operations/day-board";
import { etiquetaDeSemana, leerSemana, lunesDe } from "@/lib/school-runs/week";
import { AsignarViaje } from "../asignar-viaje";
import "../choferes.css";
import styles from "../planning.module.css";

const path = "/admin/choferes/calendario";
const fullDay = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });
const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
const hour = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Salta" });

function shiftMonth(day: string, offset: number) {
  const date = absenceDate(day);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

export default async function DriverCalendarPage({ searchParams }: {
  searchParams: Promise<{ dia?: string; vista?: string; notice?: string }>;
}) {
  const actor = await getCurrentDriverManagerOrRedirect();
  const canEditConcesiones = roleCanAccess(actor.role, ["ADMIN"]);
  const params = await searchParams;
  const today = localDateKey(new Date());
  const selected = leerSemana(params.dia) ?? today;
  const view = params.vista === "mensual" ? "mensual" : "semanal";
  const monthly = view === "mensual";
  const first = monthly ? shiftMonth(selected, 0) : lunesDe(selected);
  const last = monthly ? shiftDateKey(shiftMonth(selected, 1), -1) : shiftDateKey(first, 6);
  const title = monthly ? monthLabel.format(absenceDate(first)) : etiquetaDeSemana(first);
  const href = (day: string, nextView = view) => `${path}?${new URLSearchParams({ dia: day, vista: nextView })}`;

  const [drivers, absences, services, vehicles] = await Promise.all([
    prisma.user.findMany({
      where: { role: "DRIVER" }, orderBy: [{ name: "asc" }, { email: "asc" }],
      select: { id: true, name: true, email: true, isActive: true }
    }),
    prisma.driverAbsence.findMany({
      where: { driver: { role: "DRIVER", isActive: true }, ...absenceRange(first, last) },
      select: { id: true, driverId: true, kind: true, fromDate: true, toDate: true, approved: true }
    }),
    cargarServiciosPorDia(first, last),
    prisma.vehicle.findMany({ select: { id: true, name: true, internalNumber: true } })
  ]);
  const driverNames = new Map(drivers.map(driver => [driver.id, driver.name?.trim() || driver.email]));
  const vehicleNames = new Map(vehicles.map(vehicle => [vehicle.id, tituloDeNave(vehicle)]));
  const activeDrivers = drivers.filter(driver => driver.isActive);
  const crewLabel = (service: { vehicleId: string | null; driverId: string | null }) => {
    const vehicle = service.vehicleId ? vehicleNames.get(service.vehicleId) ?? "Nave" : "Sin nave";
    const driver = service.driverId ? driverNames.get(service.driverId) ?? "Chofer" : "Sin chofer";
    return `${vehicle} · ${driver}`;
  };

  function plan(day: string) {
    const date = absenceDate(day);
    const absencesToday = absences.filter(absence => absence.fromDate <= date && absence.toDate >= date);
    const blocked = new Set(absencesToday.filter(absence => absence.approved).map(absence => absence.driverId));
    const servicesToday = services.get(day) ?? [];
    const working = new Set(servicesToday.flatMap(service => service.driverId ? [service.driverId] : []));
    return {
      absencesToday, servicesToday, blocked, working,
      freeCount: activeDrivers.filter(driver => !blocked.has(driver.id) && !working.has(driver.id)).length
    };
  }

  const days = [];
  for (let day = first; day <= last; day = shiftDateKey(day, 1)) days.push(day);
  const detail = plan(selected);
  const selectedLabel = fullDay.format(absenceDate(selected));
  const navigate = (direction: number) => monthly ? shiftMonth(first, direction) : shiftDateKey(selected, 7 * direction);

  return (
    <AdminShell role={actor.role} title="Calendario de choferes" eyebrow="Operación"
      notice={typeof params.notice === "string" ? params.notice : undefined}
      action={<Link className="ghost-button" href={`/admin/choferes?dia=${selected}`}>Tablero del día</Link>}>
      <section className="plain-card admin-section">
        <nav className={styles.controls} aria-label="Vistas del calendario">
          <Link className={monthly ? "ghost-button" : "button"} href={href(selected, "semanal")} aria-current={monthly ? undefined : "page"}>Semanal</Link>
          <Link className={monthly ? "button" : "ghost-button"} href={href(selected, "mensual")} aria-current={monthly ? "page" : undefined}>Mensual</Link>
        </nav>
        <div className={styles.controls}>
          <Link className="ghost-button" href={href(navigate(-1))} aria-label={monthly ? "Mes anterior" : "Semana anterior"}>‹</Link>
          <h2>{title}</h2>
          <Link className="ghost-button" href={href(navigate(1))} aria-label={monthly ? "Mes siguiente" : "Semana siguiente"}>›</Link>
          <Link className="ghost-button" href={href(today)}>Hoy</Link>
          <form method="get" action={path} className={styles.controls}>
            <input type="hidden" name="vista" value={view} />
            <TemporalField label="Ir a fecha" name="dia" kind="date" defaultValue={selected} required />
            <button className="ghost-button">Ir</button>
          </form>
        </div>
        <div className={styles.scroll}>
          <div className={styles.grid}>
            {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map(day => <strong key={day} className={styles.weekday}>{day}</strong>)}
            {days.map((day, index) => {
              const summary = plan(day);
              return <Link key={day} href={`${href(day)}#agenda`} prefetch={false} className={styles.day}
                style={index === 0 ? { gridColumnStart: (absenceDate(day).getUTCDay() + 6) % 7 + 1 } : undefined}
                aria-current={day === selected ? "date" : undefined} aria-label={`${fullDay.format(absenceDate(day))}, ${summary.freeCount} libres todo el día, ${summary.servicesToday.length} servicios, ${summary.blocked.size} ausentes`}>
                <strong>{Number(day.slice(-2))}{day === today && " · Hoy"}</strong>
                <span>{summary.freeCount} libres todo el día</span>
                <span>{summary.servicesToday.length} servicios</span>
                {summary.blocked.size > 0 && <span>{summary.blocked.size} ausentes</span>}
                {!monthly && summary.servicesToday.slice(0, 3).map(service => (
                  <small key={service.clave} className={styles.calendarService}>
                    <b>{service.titulo}</b>
                    <span>{crewLabel(service)}</span>
                  </small>
                ))}
              </Link>;
            })}
          </div>
        </div>
      </section>
      <section className="plain-card admin-section" id="agenda">
        <h2>{selectedLabel}</h2>
        <div className={styles.details}>
          <div>
            <h3>Disponibilidad</h3>
            {activeDrivers.length ? <ul className={styles.rows}>
              {[...activeDrivers].sort((a, b) => Number(detail.blocked.has(a.id)) - Number(detail.blocked.has(b.id))
                || Number(detail.working.has(a.id)) - Number(detail.working.has(b.id))).map(driver => {
                const name = driverNames.get(driver.id) ?? driver.email;
                const blocked = detail.blocked.has(driver.id);
                const working = detail.working.has(driver.id);
                const records = detail.absencesToday.filter(absence => absence.driverId === driver.id);
                return <li key={driver.id}>
                  <div>
                    <Link href={`/admin/choferes/${driver.id}#ausencias`}><strong>{name}</strong></Link>
                    <div>{blocked ? (working ? "Ausente · tiene servicios asignados" : "Ausente") : working ? "Con servicios asignados" : "Libre todo el día"}</div>
                    {records.map(record => <small key={record.id} className={styles.reason}>{absenceLabel(record.kind)}{!record.approved && " · Pendiente"}</small>)}
                  </div>
                  {!blocked && <AsignarViaje key={selected} origen="calendario" vista={view} dia={selected} fechaTexto={selectedLabel} driverId={driver.id} nombre={name} />}
                </li>;
              })}
            </ul> : <p className="muted">No hay choferes activos.</p>}
          </div>
          <div>
            <h3>Servicios del día</h3>
            {detail.servicesToday.length ? <ul className={styles.rows}>
              {[...detail.servicesToday].sort((a, b) => +a.desde - +b.desde).map(service => <li key={service.clave}>
                <div>
                  {service.area === "CONCESION" && !canEditConcesiones ? <strong>{service.titulo}</strong> :
                    <Link href={service.href}><strong>{service.titulo}</strong></Link>}
                  <div>{ETIQUETA_AREA[service.area]} · {service.turno ?? `${hour.format(service.desde)}–${hour.format(service.hasta)}`}</div>
                  <small>{crewLabel(service)}</small>
                </div>
                {service.area === "CONCESION" && !canEditConcesiones && (
                  <ServiceCrewButton kind="CONCESION" id={service.clave.split(":")[1]} title={service.titulo} trigger="Editar asignación" />
                )}
                {((service.area === "CONCESION" && canEditConcesiones) || service.area === "VIAJE_ESPECIAL") && (
                  <Link className="ghost-button" href={`${service.href}/editar`} aria-label={`Editar asignación de ${service.titulo}`}>Editar asignación</Link>
                )}
              </li>)}
            </ul> : <p className="muted">No hay servicios para esta fecha.</p>}
          </div>
        </div>
      </section>
    </AdminShell>
  );
}
