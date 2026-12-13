import { calendarEventResponse, fullDate, type CalendarEvent } from "@/lib/admin/calendar-event";
import { isAdminRole, isOfficeRole, type AppRole } from "@/lib/auth/roles";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { listAdminSchedules } from "@/lib/booking/repository";
import { prisma } from "@/lib/db/prisma";
import { salidasDeTerminal } from "@/lib/public-service/board";
import { assignmentLabel, departureUnits } from "../../agenda-data";
import { clock, departureLinks } from "../../view";

const bookingStatuses: Record<string, string> = {
  CONFIRMED: "Confirmada", PENDING_PAYMENT: "Pago pendiente", DOCUMENTATION_PENDING: "Documentación pendiente", CANCELLED: "Cancelada"
};

async function departureEvent(id: string, role: AppRole): Promise<CalendarEvent | null> {
  const schedules = await listAdminSchedules({ scheduleIds: [id], activeRoutesOnly: true });
  const [row] = salidasDeTerminal(schedules);
  if (!row) return null;
  const [schedule] = schedules;
  const date = argentinaDateKey(row.salidaAt);
  const arrival = argentinaDateKey(row.llegadaAt);
  const admin = isAdminRole(role);
  const { sheet, sale, route } = departureLinks(row, date, admin);
  const units = departureUnits(row);
  const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: schedule.currency ?? "ARS" });
  const reservations = await prisma.reservation.findMany({
    where: { scheduleId: id }, orderBy: { createdAt: "asc" },
    select: { code: true, passengerCount: true, status: true, passenger: { select: { firstName: true, lastName: true } } }
  });
  const sections: CalendarEvent["sections"] = [{
    title: "Ocupación y venta", rows: [
      { label: "Lugares ocupados", value: row.capacidad ? row.ocupados + " de " + row.capacidad : String(row.ocupados) },
      { label: "Lugares libres", value: row.capacidad ? String(row.libres) : "Cupo por definir" },
      { label: "Venta", value: !row.vendible ? "Cerrada" : row.libres ? "Disponible" : "Completa" },
      ...(schedule.priceCents != null ? [{ label: "Tarifa", value: money.format(schedule.priceCents / 100) }] : [])
    ]
  }];
  if (reservations.length) sections.push({
    title: "Reservas de la salida (" + reservations.length + ")", collapsible: true,
    rows: reservations.map(r => ({
      label: r.passenger.firstName + " " + r.passenger.lastName + " · " + r.code,
      value: r.passengerCount + (r.passengerCount === 1 ? " lugar" : " lugares") + " · " + (bookingStatuses[r.status] ?? r.status),
      href: "/admin/reservas/" + encodeURIComponent(r.code)
    }))
  });
  const arrivalDay = arrival === date ? "" : " del " + arrival.split("-").reverse().join("/");
  return {
    category: "Servicio público", title: row.recorrido,
    statusKey: row.estado, status: row.estadoLabel, date: fullDate.format(new Date(date)), time: row.hora,
    passengers: row.ocupados, alerts: [],
    editLabel: admin ? "Editar salida" : undefined, recordLabel: admin ? "Ver ficha completa" : "Hoja del chofer",
    actions: [
      ...(sale ? [{ kind: "reservation" as const, label: "Vender pasaje", href: sale }] : []),
      ...(admin ? [{ label: "Hoja del chofer", href: sheet }, { label: "Ver ruta", href: route }] : [])
    ],
    itinerary: [{
      title: "Salida " + row.hora + " → Llegada " + clock.format(row.llegadaAt) + arrivalDay,
      schedule: "", description: "", stops: (schedule.stopFares ?? []).map(stop => stop.name + " · " + money.format(stop.priceCents / 100))
    }],
    crew: units.filter(u => u.vehicleId || u.driverId).map(u => ({
      vehicle: u.vehicleName, driver: u.driverName ?? "Sin chofer",
      window: u.vehicleId === row.vehicleId ? row.patente ?? undefined : undefined
    })),
    assignment: admin && !["CANCELLED", "DEPARTED"].includes(row.estado) && date >= argentinaDateKey() ? {
      kind: "RUTA", id, trigger: assignmentLabel({ ...row, units }) ?? "Cambiar nave y chofer"
    } : undefined,
    sections
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return calendarEventResponse(request, isOfficeRole, role => departureEvent(id, role));
}
