import Link from "next/link";
import { AdminSubmitButton, AdminToast } from "@/app/admin/form-ui";
import { TemporalField } from "@/components/temporal/temporal-field";
import { EMPLOYEE_REPORT_PATH, employeeDayLabels } from "@/lib/admin/employee-calendar";
import { prisma } from "@/lib/db/prisma";
import { tituloDeNave } from "@/lib/fleet/titulo-de-nave";
import { localDateKey } from "@/lib/operations/day-board";
import { fechaUTC } from "@/lib/school-runs/week";
import { saveOwnWorkday } from "./actions";
import { getActiveEmployeeAccount } from "./employee-account";
import "../profile.css";

export const metadata = { title: "Mis jornadas · Araucana", robots: { index: false, follow: false } };
const dateFormat = new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "UTC" });

export default async function MyWorkdaysPage({ searchParams }: {
  searchParams: Promise<{ fecha?: string; notice?: string }>;
}) {
  const user = await getActiveEmployeeAccount();
  const params = await searchParams;
  const today = localDateKey(new Date());
  const requestedDate = typeof params.fecha === "string" ? params.fecha : "";
  const date = fechaUTC(requestedDate) && requestedDate <= today ? requestedDate : today;
  const employee = await prisma.employee.findUnique({ where: { userId: user.id }, select: { id: true } });
  const driver = user.role === "DRIVER";
  const vehicleFields = { id: true, name: true, internalNumber: true } as const;
  const dayFields = {
    date: true, activity: true, status: true, reportedByEmployee: true, sourceVehicle: true,
    vehicle: { select: vehicleFields }
  } as const;
  const [records, selected, vehicles] = employee ? await Promise.all([
    prisma.employeeDay.findMany({ where: { employeeId: employee.id, status: { not: "UNSET" } }, orderBy: { date: "desc" }, take: 20, select: dayFields }),
    prisma.employeeDay.findUnique({ where: { employeeId_date: { employeeId: employee.id, date: fechaUTC(date)! } }, select: dayFields }),
    driver ? prisma.vehicle.findMany({ where: { isActive: true }, select: vehicleFields, orderBy: { internalNumber: "asc" } }) : []
  ]) : [[], null, []] as const;
  const editing = selected?.reportedByEmployee && selected.status === "WORK" ? selected : null;
  const back = driver ? "/chofer" : "/perfil";

  return <main className="page-shell section profile-page">
    <Link href={back}>{driver ? "Volver a Mi jornada" : "Volver a Mi perfil"}</Link>
    <h1 className="section-title">Mis jornadas</h1>
    <AdminToast message={typeof params.notice === "string" ? params.notice : undefined} />
    {employee ? <>
      <section className="form-panel">
        <h2>{editing ? "Editar jornada trabajada" : "Registrar jornada trabajada"}</h2>
        <form key={date} action={saveOwnWorkday} className="admin-form-grid">
          <TemporalField kind="date" name="date" label="Fecha" defaultValue={date} max={today} required />
          <label className="span-2">Actividad realizada
            <textarea name="activity" rows={2} required maxLength={500} defaultValue={editing?.activity ?? ""} />
          </label>
          {driver && <label className="span-2">Nave usada (opcional)
            <select name="vehicleId" defaultValue={editing?.vehicle?.id ?? ""}>
              <option value="">Sin nave seleccionada</option>
              {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{tituloDeNave(vehicle)}</option>)}
            </select>
          </label>}
          <div className="form-actions"><AdminSubmitButton>Guardar jornada</AdminSubmitButton></div>
        </form>
      </section>
      <section className="admin-section">
        <h2>Últimas jornadas</h2>
        {records.length ? <ul>{records.map(({ date, status, activity, vehicle, sourceVehicle, reportedByEmployee }) => {
          const day = date.toISOString().slice(0, 10);
          return <li key={day}>
            <strong>{dateFormat.format(date)}</strong> · {employeeDayLabels[status]}
            {activity && <> · {activity}</>}
            {(vehicle || sourceVehicle) && <> · {vehicle ? tituloDeNave(vehicle) : sourceVehicle}</>}
            {reportedByEmployee && status === "WORK" && day <= today && <> · <Link href={`${EMPLOYEE_REPORT_PATH}?fecha=${day}`}>Editar</Link></>}
          </li>;
        })}</ul> : <p>Todavía no hay jornadas registradas.</p>}
      </section>
    </> : <p>Tu cuenta todavía tiene pendiente la vinculación a una ficha de Empleados.</p>}
  </main>;
}
