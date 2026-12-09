import { calendarEventResponse, fullDate, type CalendarEvent } from "@/lib/admin/calendar-event";
import { isAdminRole } from "@/lib/auth/roles";
import { etiquetaDeConcesion } from "@/lib/school-runs/kinds";
import { driverName, loadSchoolEvent, vehicleName } from "../../agenda-data";
import { statuses } from "../../view";

async function schoolEvent(id: string): Promise<CalendarEvent | null> {
  const service = await loadSchoolEvent(id);
  if (!service) return null;
  const { run, source, units, warnings, estado, turno } = service;
  const alerts = warnings.map(warning => ({
    label: (warning.seguro ? "Choque de horario · " : "Revisar horario · ") + warning.label,
    text: warning.detalle
  }));
  if (run.review) alerts.unshift({ label: "Pendiente de revisión", text: run.review });

  const sections: CalendarEvent["sections"] = [];
  if (source && typeof source === "object" && !Array.isArray(source)) {
    const rows = [
      { label: "Hoja", value: source.sheet }, { label: "Fila", value: source.row },
      { label: "Chofer", value: source.driver || source.driver1 }, { label: "Segundo chofer", value: source.driver2 },
      { label: "Nave", value: source.vehicle }
    ].flatMap(({ label, value }) => value != null && value !== "" ? [{ label, value: String(value) }] : []);
    if (rows.length) sections.push({ title: "Planilla de origen", rows, collapsible: true });
  }
  return {
    title: run.routeName, category: "Concesiones · " + etiquetaDeConcesion(run.kind), editLabel: "Editar servicio",
    statusKey: estado, status: statuses[estado], date: fullDate.format(run.serviceDate), time: turno.etiqueta,
    crew: units.filter(unit => unit.vehicleId || unit.driverId).map(unit => ({ vehicle: vehicleName(unit), driver: driverName(unit) })),
    assignment: units.some(unit => !unit.vehicleId || !unit.driverId) ? {
      kind: "CONCESION", id, trigger: units.some(unit => !unit.vehicleId) ? "Sin nave asignada" : "Sin chofer asignado"
    } : undefined,
    companion: run.companion, notes: run.notes, alerts, sections
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return calendarEventResponse(request, isAdminRole, () => schoolEvent(id));
}
