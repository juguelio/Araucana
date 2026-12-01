import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import Link from "next/link";
import { vehicleDetails } from "@/lib/booking/schedule-vehicle";
import type { AdminScheduleRowDto } from "@/lib/booking/types";
import { deleteScheduleAction, setScheduleStatusAction } from "../../../salidas/actions";

export type CalendarSchedule = Pick<
  AdminScheduleRowDto,
  "id" | "vehicleId" | "vehicleName" | "vehiclePlate" | "vehicleInternalNumber" | "extraVehicleNames" | "availableSeats" | "totalSeats" | "status"
>;

export function statusLabel(status: string) {
  return { OPEN: "Abierta", DOCUMENTATION: "Documentación", CLOSED: "Cerrada" }[status] ?? status;
}

/**
 * Una salida en el calendario de la ruta: hora, cupo, la nave asignada y el cambio rápido de nave
 * sin abrir el formulario completo. El nombre y el interno van a la vista porque son los datos con
 * los que el despachante arma la semana.
 */
export function ScheduleCard({ schedule, routeId, timeLabel }: {
  schedule: CalendarSchedule;
  routeId: string;
  timeLabel: string;
}) {
  const nave = { name: schedule.vehicleName, licensePlate: schedule.vehiclePlate, internalNumber: schedule.vehicleInternalNumber };
  const detalle = vehicleDetails(nave);

  return (
    <article
      className={`calendar-schedule ${schedule.status === "CLOSED" ? "is-closed" : ""}`}
      data-estado={schedule.status}
      data-completa={(schedule.totalSeats > 0 && schedule.availableSeats === 0) || undefined}
    >
      <div className="calendar-schedule-line">
        <strong>{timeLabel}</strong>
        <span className="calendar-schedule-cupo" title="Lugares libres / total">{schedule.availableSeats}/{schedule.totalSeats}</span>
      </div>
      <small className="calendar-schedule-estado">{statusLabel(schedule.status)}</small>
      <p className="calendar-schedule-vehicle">
        <strong>{schedule.vehicleName}</strong>
        {detalle ? <span>{detalle}</span> : null}
        {schedule.extraVehicleNames?.length ? <span>+ {schedule.extraVehicleNames.join(" + ")}</span> : null}
      </p>
      <ServiceCrewButton kind="RUTA" id={schedule.id} title={`Salida de las ${timeLabel}`} />
      <div className="calendar-schedule-actions">
        <Link href={`/admin/rutas/${routeId}/salidas/${schedule.id}`}>Reservas y naves</Link>
        <Link href={`/admin/rutas/${routeId}/salidas/${schedule.id}/editar`}>Editar</Link>
        <form action={setScheduleStatusAction}>
          <input type="hidden" name="id" value={schedule.id} />
          <input type="hidden" name="status" value={schedule.status === "CLOSED" ? "OPEN" : "CLOSED"} />
          <button type="submit">{schedule.status === "CLOSED" ? "Abrir" : "Cerrar"}</button>
        </form>
        <form action={deleteScheduleAction}>
          <input type="hidden" name="id" value={schedule.id} />
          <button type="submit" aria-label="Eliminar salida">×</button>
        </form>
      </div>
    </article>
  );
}
