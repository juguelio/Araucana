import { reservaDeVuelo } from "../../aeropuerto/reservar-vuelo";
import { calendarEventResponse, fullDate } from "@/lib/admin/calendar-event";
import { isAdminRole, isOfficeRole } from "@/lib/auth/roles";
import { leerSemana } from "@/lib/school-runs/week";
import { AREA_LABEL, boardStatus, boardTime } from "../board-calendar-data";
import { boardForDate, loadBoardRange } from "../board-data";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return calendarEventResponse(request, isOfficeRole, async role => {
    const date = leerSemana(params.get("date"));
    if (!date) return null;
    const data = await loadBoardRange(date, date);
    const row = boardForDate(data, date).rows.find(r => r.key === params.get("key"));
    if (!row || row.area === "ESPECIAL") return null;
    const flight = row.area === "AEROPUERTO" ? data.flights.find(f => f.id === row.serviceId) : undefined;
    const sale = flight && await reservaDeVuelo(flight);
    const route = row.area === "RUTA";
    const admin = isAdminRole(role);
    const status = boardStatus(row);
    return {
      title: row.title, category: AREA_LABEL[row.area], status,
      statusKey: row.overbooked ? "choque" : row.missingDriver || row.missingVehicle ? "falta" : "revisar",
      date: fullDate.format(new Date(date)), time: [row.atLabel, boardTime(row)].filter((v,i,a) => a.indexOf(v) === i).join(" · "),
      passengers: row.passengers, recordLabel: route && !admin ? "Hoja del chofer" : "Gestionar servicio",
      editLabel: route && admin ? "Editar salida" : undefined,
      actions: [
        ...(sale ? [{ kind: "reservation" as const, ...sale }] : []),
        { label: "Ver en Día", href: "/admin/salidas-del-dia?date=" + date + "#" + encodeURIComponent(row.key) },
        ...(row.area === "AEROPUERTO" ? [{ label: "Editar vuelo", href: row.editHref }] : [])
      ],
      alerts: row.status && status !== row.status ? [{ label: "Estado", text: row.status }] : [],
      crew: row.units.map(u => ({ vehicle: u.vehicleName, driver: u.driverName ?? "Sin chofer" })),
      assignment: route && !admin ? undefined : {
        kind: row.area, id: row.serviceId, day: date, trigger: row.units.length ? "Cambiar nave y chofer" : "Asignar nave y chofer"
      },
      sections: [{ title: "Servicio", rows: [
        ...(row.detail ? [{ label: "Recorrido", value: row.detail }] : []),
        { label: "Capacidad", value: row.capacity == null ? "Sin definir" : String(row.capacity) }
      ] }]
    };
  });
}
