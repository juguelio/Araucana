import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { CalendarDialogIcon } from "@/components/service-agenda/calendar-dialog";
import { tituloMes } from "@/components/service-agenda/calendar";
import { MonthGrid } from "@/components/service-agenda/month-grid";
import { MonthToolbar } from "@/components/service-agenda/month-toolbar";
import agenda from "@/components/service-agenda/agenda.module.css";
import dialog from "@/components/service-agenda/event-dialog.module.css";
import styles from "@/components/service-agenda/month.module.css";
import { TemporalField } from "@/components/temporal/temporal-field";
import {
  EMPLOYEE_CALENDAR_PATH, EMPLOYEES_PATH, calendarHref, employeeDayLabels, employeeDayStatuses
} from "@/lib/admin/employee-calendar";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { getManagedUserRoleName } from "@/lib/admin/users";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { tituloDeNave } from "@/lib/fleet/titulo-de-nave";
import { localDateKey } from "@/lib/operations/day-board";
import { fechaUTC, leerSemana } from "@/lib/school-runs/week";
import { AdminSubmitButton, AdminToast } from "../../form-ui";
import { saveEmployeeDays } from "../employee-actions";
import { EmployeeDialog } from "../employee-dialog";
import { EmployeesNavigation } from "../employees-navigation";

const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });

export default async function EmployeeCalendarPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const query = (key: string) => typeof params[key] === "string" ? params[key] : undefined;
  const today = localDateKey(new Date());
  const date = leerSemana(query("dia"));
  const month = calendarMonth(query("mes") ?? date?.slice(0, 7), today, date);
  const modalOpen = date === month.selected;
  const people = (await prisma.employee.findMany({ select: { id: true, name: true, user: { select: { role: true } } } }))
    .map(({ id, name, user }) => ({ id, label: `${name} · ${user ? getManagedUserRoleName(user.role) : "Cuenta pendiente"}` }))
    .sort((a, b) => a.label.localeCompare(b.label, "es-AR"));
  const employee = people.find(({ id }) => id === query("empleado"));
  const editing = modalOpen ? people.find(({ id }) => id === query("editar")) : undefined;
  const showEditor = modalOpen && (Boolean(editing) || (query("crear") === "1" && people.length > 0));
  const filters: Record<string, string> = employee ? { empleado: employee.id } : {};
  const monthParams = { mes: month.key, ...filters };
  const monthHref = calendarHref(monthParams);
  const dayLink = (day: string, extra: Record<string, string> = {}) => calendarHref({ ...monthParams, dia: day, ...extra });
  const dayHref = dayLink(month.selected);
  const createHref = dayLink(month.selected, { crear: "1" });
  const notice = query("notice");

  const records = await prisma.employeeDay.findMany({
    where: { date: month.range, status: { not: "UNSET" }, ...(employee ? { employeeId: employee.id } : {}) },
    select: {
      date: true, status: true, note: true, activity: true, sourceVehicle: true,
      vehicle: { select: { id: true, name: true, internalNumber: true } },
      employee: { select: { id: true, name: true } }
    },
    orderBy: { employee: { name: "asc" } }
  });
  const byDate = new Map<string, typeof records>();
  for (const record of records) {
    const day = record.date.toISOString().slice(0, 10);
    const entries = byDate.get(day);
    if (entries) entries.push(record);
    else byDate.set(day, [record]);
  }
  const selectedDays = byDate.get(month.selected) ?? [];
  const event = selectedDays.find(({ employee: person }) => person.id === query("jornada"));
  const selectedRecord = selectedDays.find(({ employee: person }) => person.id === editing?.id);
  const vehicles = showEditor ? await prisma.vehicle.findMany({
    where: { OR: [{ isActive: true }, ...(selectedRecord?.vehicle ? [{ id: selectedRecord.vehicle.id }] : [])] },
    select: { id: true, name: true, internalNumber: true },
    orderBy: { internalNumber: "asc" }
  }) : [];
  const worked = records.filter(({ status }) => status === "WORK").length;
  const monthTitle = tituloMes(month.range.gte);
  const dateTitle = fullDate.format(fechaUTC(month.selected)!);
  const eventFacts = event && Object.entries({
    Actividad: event.status === "WORK" && event.activity,
    "Nave usada": event.status === "WORK" && (event.vehicle ? tituloDeNave(event.vehicle) : event.sourceVehicle),
    Observación: event.note
  }).filter(([, value]) => value);
  const days = month.days.map(day => ({
    date: day,
    href: dayLink(day),
    cards: (byDate.get(day) ?? []).map(({ employee: person, status }) => ({
      id: person.id, title: person.name, hour: "", stage: employeeDayLabels[status], statusKey: status,
      detail: `${person.name} · ${employeeDayLabels[status]} · ${fullDate.format(fechaUTC(day)!)}`,
      href: dayLink(day, { jornada: person.id })
    }))
  }));

  return <AdminShell role={actor.role} eyebrow="CRM" title="Empleados" notice={modalOpen ? undefined : notice}
    action={people.length > 0 ? <Link className="button" href={createHref} scroll={false} aria-haspopup="dialog">Crear jornada</Link> : undefined}>
    <div className={`${agenda.week} ${styles.month}`}>
      <EmployeesNavigation role={actor.role} current="calendar" />
      <MonthToolbar path={EMPLOYEE_CALENDAR_PATH} key={employee?.id ?? "todos"} month={month.key} label={monthTitle}
        previous={month.previous} next={month.next} current={today.slice(0, 7)} query={new URLSearchParams(filters).toString()}
        filterCount={employee ? 1 : 0} showFilters={Boolean(employee)}>
        <form method="get" action={EMPLOYEE_CALENDAR_PATH} className="admin-form-grid employees-filter">
          <input type="hidden" name="mes" value={month.key} />
          <label>Empleado
            <select name="empleado" defaultValue={employee?.id ?? ""}>
              <option value="">Todos los empleados</option>
              {people.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <div className="form-actions"><button type="submit" className="button">Filtrar</button></div>
        </form>
      </MonthToolbar>
      <div className={styles.overview}>
        <div className={styles.totals} aria-live="polite">
          <strong>{worked} {worked === 1 ? "jornada de trabajo" : "jornadas de trabajo"}</strong><span>en el mes</span>
        </div>
        {employee && <Link className={styles.current} href={calendarHref({ mes: month.key })} scroll={false}>Ver todos los empleados</Link>}
      </div>
      {people.length === 0 && <p className={styles.empty}>Para empezar, <Link href={`${EMPLOYEES_PATH}?ficha=nueva`}>registrá un empleado</Link>.</p>}
      <MonthGrid start={month.range.gte} days={days} today={today} label={monthTitle} singular="jornada" plural="jornadas" pageDialogs />
    </div>

    {showEditor ? <EmployeeDialog key={`editar/${month.selected}/${editing?.id ?? "nueva"}`} title={editing ? "Editar jornada" : "Crear jornada"}
      eyebrow="Calendario laboral" closeHref={monthHref}>
      <form className="admin-form-grid employee-modal-form"
        action={saveEmployeeDays.bind(null, { date: month.selected, employee: employee?.id ?? "", editing: editing?.id })}>
        <AdminToast message={notice} />
        <label className="span-2">Empleado de la jornada
          <select name="employeeId" required defaultValue={editing?.id ?? employee?.id ?? ""}>
            <option value="" disabled>Elegí un empleado</option>
            {people.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <TemporalField label="Desde" kind="date" name="from" defaultValue={month.selected} required />
        <TemporalField label="Hasta (opcional)" kind="date" name="to" />
        <label className="span-2">Estado de la jornada
          <select name="status" defaultValue={selectedRecord?.status ?? "WORK"}>
            {employeeDayStatuses.map(status => <option key={status} value={status}>{employeeDayLabels[status]}</option>)}
          </select>
        </label>
        <label className="span-2">Actividad (opcional)
          <input name="activity" maxLength={500} defaultValue={selectedRecord?.activity ?? ""} />
        </label>
        <label className="span-2">Nave usada (opcional)
          <select name="vehicleId" defaultValue={selectedRecord?.vehicle?.id ?? ""}>
            <option value="">Sin nave seleccionada</option>
            {vehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{tituloDeNave(vehicle)}</option>)}
          </select>
        </label>
        <label className="span-2">Observación (opcional)
          <textarea name="note" maxLength={300} rows={2} defaultValue={selectedRecord?.note ?? ""} />
        </label>
        <div className="form-actions span-2">
          <AdminSubmitButton>Guardar jornada</AdminSubmitButton>
          <Link href={dayHref} className="ghost-button" replace scroll={false}>Cancelar</Link>
        </div>
      </form>
    </EmployeeDialog> : modalOpen && event ? <EmployeeDialog key={`jornada/${month.selected}/${event.employee.id}`}
      title={event.employee.name} closeHref={monthHref}
      eyebrow={<>Jornada laboral <span className={dialog.badge} data-status={event.status}>
        <i className={styles.dot} />{employeeDayLabels[event.status]}</span></>}
      footer={<>
        <Link href={dayHref} replace scroll={false}>Ver el día completo</Link>
        <Link href={dayLink(month.selected, { editar: event.employee.id })} className={dialog.edit} replace scroll={false} aria-haspopup="dialog">
          <CalendarDialogIcon name="edit" />Editar jornada
        </Link>
      </>}>
      <div className={dialog.summary}><span><CalendarDialogIcon name="calendar" /><time dateTime={month.selected}>{dateTitle}</time></span></div>
      <section aria-label="Detalle de la jornada">
        {eventFacts?.length ? <dl className={dialog.facts}>{eventFacts.map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        )}</dl> : <p>Sin detalles adicionales.</p>}
      </section>
    </EmployeeDialog> : modalOpen && <EmployeeDialog key={`dia/${month.selected}`} title={dateTitle[0].toUpperCase() + dateTitle.slice(1)} eyebrow="Jornadas del día" closeHref={monthHref}
      footer={<>
        <Link href={monthHref} replace scroll={false}>Volver al calendario</Link>
        {people.length > 0 && <Link href={createHref} className={dialog.edit} replace scroll={false} aria-haspopup="dialog">Crear jornada</Link>}
      </>}>
      <section aria-label="Jornadas del día" className={styles.month}>
        <AdminToast message={notice} />
        {selectedDays.length > 0 ? <ul className="employee-day-list">{selectedDays.map(({ employee: person, status, note, activity, sourceVehicle, vehicle }) =>
          <li key={person.id}>
            <div>
              <Link href={dayLink(month.selected, { jornada: person.id })} aria-haspopup="dialog" replace scroll={false}>{person.name}</Link>
              {status === "WORK" && activity && <small>{activity}</small>}
              {status === "WORK" && (vehicle || sourceVehicle) && <small>Nave usada · {vehicle ? tituloDeNave(vehicle) : sourceVehicle}</small>}
              {note && <small>{note}</small>}
            </div>
            <span className={dialog.badge} data-status={status}><i className={styles.dot} />{employeeDayLabels[status]}</span>
            <Link href={dayLink(month.selected, { editar: person.id })} aria-label={`Editar jornada de ${person.name}`}
              aria-haspopup="dialog" replace scroll={false}>Editar</Link>
          </li>)}</ul> : <p>No hay jornadas registradas para esta fecha.</p>}
      </section>
    </EmployeeDialog>}
  </AdminShell>;
}
