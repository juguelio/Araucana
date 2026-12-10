import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { MonthCalendarFrame } from "@/components/monthly-calendar/monthly-calendar";
import { TemporalField } from "@/components/temporal/temporal-field";
import {
  EMPLOYEE_CALENDAR_PATH, EMPLOYEES_PATH, calendarHref,
  employeeDayLabels, employeeDayStatuses
} from "@/lib/admin/employee-calendar";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { getManagedUserRoleName } from "@/lib/admin/users";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { tituloDeNave } from "@/lib/fleet/titulo-de-nave";
import { localDateKey } from "@/lib/operations/day-board";
import { fechaUTC } from "@/lib/school-runs/week";
import { AdminSubmitButton } from "../../form-ui";
import { saveEmployeeDays } from "../employee-actions";
import { EmployeesNavigation } from "../employees-navigation";

const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });

export default async function EmployeeCalendarPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await getCurrentAdminOrRedirect();
  const params = await searchParams;
  const query = (key: string) => typeof params[key] === "string" ? params[key] : undefined;
  const today = localDateKey(new Date());
  const month = calendarMonth(query("mes"), today, query("dia"));
  const people = (await prisma.employee.findMany({ select: { id: true, name: true, user: { select: { role: true } } } }))
    .map(({ id, name, user }) => ({ id, name, label: `${name} · ${user ? getManagedUserRoleName(user.role) : "Cuenta pendiente"}` }))
    .sort((a, b) => a.name.localeCompare(b.name, "es-AR"));
  const employee = people.find(({ id }) => id === query("empleado"));
  const editing = people.find(({ id }) => id === query("editar")) ?? employee;
  const filters: Record<string, string> = employee ? { empleado: employee.id } : {};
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
  const selectedDate = fullDate.format(fechaUTC(month.selected)!);
  const selectedRecord = selectedDays.find(({ employee: person }) => person.id === editing?.id);
  const vehicles = people.length ? await prisma.vehicle.findMany({
    where: { OR: [{ isActive: true }, ...(selectedRecord?.vehicle ? [{ id: selectedRecord.vehicle.id }] : [])] },
    select: { id: true, name: true, internalNumber: true },
    orderBy: { internalNumber: "asc" }
  }) : [];
  const dayLink = (day: string, edit?: string) => calendarHref({
    mes: month.key, dia: day, ...filters, ...(edit ? { editar: edit } : {})
  }, edit ? "#editar-jornada" : "#jornadas-del-dia");
  const worked = records.filter(({ status }) => status === "WORK").length;

  return (
    <AdminShell role={actor.role} eyebrow="CRM" title="Empleados" notice={query("notice")}>
      <EmployeesNavigation role={actor.role} current="calendar" />
      {people.length ? <form method="get" action={EMPLOYEE_CALENDAR_PATH} className="admin-form-grid employees-filter">
        <input type="hidden" name="mes" value={month.key} />
        <input type="hidden" name="dia" value={month.selected} />
        <label>Empleado
          <select name="empleado" defaultValue={employee?.id ?? ""} key={employee?.id}>
            <option value="">Todos los empleados</option>
            {people.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <div className="form-actions">
          <button type="submit" className="button">Filtrar</button>
          <p className="muted">{worked} {worked === 1 ? "jornada de trabajo" : "jornadas de trabajo"} en el mes</p>
        </div>
      </form> : <p>Para empezar, <Link href={`${EMPLOYEES_PATH}?ficha=nueva`}>registrá un empleado</Link>.</p>}

      <MonthCalendarFrame month={month} today={today} path={EMPLOYEE_CALENDAR_PATH} filters={filters}>
        <div className="monthly-grid employee-month">
          {weekdays.map((day) => <strong className="monthly-weekday" key={day}>{day}</strong>)}
          {month.days.map((day, index) => {
            const entries = byDate.get(day) ?? [];
            const count = entries.filter(({ status }) => status === "WORK").length;
            const record = employee ? entries[0] : undefined;
            const summary = record ? employeeDayLabels[record.status] : employee
              ? "Sin registro" : `${count} en trabajo, ${entries.length} registros`;
            return <Link key={day} href={dayLink(day)} prefetch={false} className="monthly-day employee-date"
              data-selected={day === month.selected || undefined}
              style={index === 0 ? { gridColumnStart: (month.range.gte.getUTCDay() + 6) % 7 + 1 } : undefined}
              aria-current={day === today ? "date" : undefined} aria-label={`${fullDate.format(fechaUTC(day)!)}, ${summary}`}>
              <strong>{Number(day.slice(-2))}</strong>
              {record && <span className="employee-state" data-state={record.status}>{employeeDayLabels[record.status]}</span>}
              {!employee && entries.length > 0 && <span className="monthly-count">{count}<span> en trabajo</span></span>}
              {!employee && entries.filter(({ status }) => status === "WORK").slice(0, 2).map(({ employee: person }) =>
                <span key={person.id} className="monthly-name">{person.name}</span>)}
            </Link>;
          })}
        </div>
      </MonthCalendarFrame>

      <section id="jornadas-del-dia" className="employee-day" aria-label="Jornadas del día">
        <h2>{selectedDate}</h2>
        <div className="employee-day-layout">
          <div>
            {selectedDays.length ? <ul className="employee-day-list">{selectedDays.map(({ employee: person, status, note, activity, sourceVehicle, vehicle }) =>
              <li key={person.id}>
                <div>
                  <strong>{person.name}</strong>
                  {status === "WORK" && activity && <small>{activity}</small>}
                  {status === "WORK" && (vehicle || sourceVehicle) && <small>Nave usada · {vehicle ? tituloDeNave(vehicle) : sourceVehicle}</small>}
                  {note && <small>{note}</small>}
                </div>
                <span className="employee-state" data-state={status}>{employeeDayLabels[status]}</span>
                <Link className="ghost-button" href={dayLink(month.selected, person.id)} aria-label={`Editar jornada de ${person.name}`}>Editar</Link>
              </li>)}</ul> : <p className="muted">No hay jornadas registradas para esta fecha.</p>}
          </div>
          {people.length > 0 && <form id="editar-jornada" key={`${month.selected}/${editing?.id ?? ""}/${selectedRecord?.status ?? ""}/${selectedRecord?.note ?? ""}/${selectedRecord?.activity ?? ""}/${selectedRecord?.vehicle?.id ?? ""}`}
            action={saveEmployeeDays.bind(null, { date: month.selected, employee: employee?.id ?? "" })}
            className="admin-form-grid employee-day-form">
            <h3 className="span-2">{selectedRecord ? "Editar jornada" : "Registrar jornada"}</h3>
            <label className="span-2">Empleado de la jornada
              <select name="employeeId" required defaultValue={editing?.id ?? ""}>
                <option value="" disabled>Elegí un empleado</option>
                {people.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <TemporalField label="Desde" kind="date" name="from" defaultValue={month.selected} required />
            <TemporalField label="Hasta (opcional)" kind="date" name="to" />
            <label className="span-2">Estado de la jornada
              <select name="status" defaultValue={selectedRecord?.status ?? "WORK"}>
                {employeeDayStatuses.map((status) => <option key={status} value={status}>{employeeDayLabels[status]}</option>)}
              </select>
            </label>
            <label className="span-2">Actividad (opcional)
              <input name="activity" maxLength={500} defaultValue={selectedRecord?.activity ?? ""} />
            </label>
            <label className="span-2">Nave usada (opcional)
              <select name="vehicleId" defaultValue={selectedRecord?.vehicle?.id ?? ""}>
                <option value="">Sin nave seleccionada</option>
                {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{tituloDeNave(vehicle)}</option>)}
              </select>
            </label>
            <label className="span-2">Observación (opcional)
              <textarea name="note" maxLength={300} rows={2} defaultValue={selectedRecord?.note ?? ""} />
            </label>
            <div className="form-actions span-2"><AdminSubmitButton>Guardar jornada</AdminSubmitButton></div>
          </form>}
        </div>
      </section>
    </AdminShell>
  );
}
