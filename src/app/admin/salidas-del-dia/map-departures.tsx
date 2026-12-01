"use client";

import Link from "next/link";
import { useState } from "react";
import type { MapAssignment, MapCrewUnit, MapMovement } from "@/lib/operations/route-map";
import { FleetAssignmentForm } from "../fleet-assignment-form";
import { assignVehicleAction } from "../aeropuerto/actions";
import { assignChapelcoVehicle } from "../chapelco/actions";
import { addSpecialVehicleAction, saveScheduleCrewAction, setChapelcoDriverAction, setSpecialDriverAction } from "./actions";
import type { Option } from "./crew-form";

export type CrewOptions = { vehicles: Option[]; drivers: Option[]; canEditRoutes: boolean };
const dateFormat = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (day: string) => dateFormat.format(new Date(day));
const clock = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function CrewEditor({ movement, assignment, unit, options, hour }: {
  movement: MapMovement; assignment: MapAssignment; unit?: MapCrewUnit; options: CrewOptions; hour: string;
}) {
  const { area, firstDay, lastDay } = movement;
  const fields = <>
    <input type="hidden" name="volver" value="tablero" />
    <input type="hidden" name="vista" value="mapa" />
    <input type="hidden" name="date" value={firstDay} />
    <input type="hidden" name="hora" value={hour} />
    <input type="hidden" name="id" value={unit?.id ?? assignment.serviceId} />
    <label>Chofer<select aria-label="Chofer" name="driverId" defaultValue={unit?.driver?.id ?? ""}>
      <option value="">Sin chofer</option>
      {unit?.driver && !options.drivers.some(d => d.id === unit.driver?.id) && <option value={unit.driver.id}>{unit.driver.label} (inactivo)</option>}
      {options.drivers.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
    </select></label>
    <button className="ghost-button" type="submit">Guardar asignación</button>
  </>;

  if (unit && (area === "ESPECIAL" || area === "CHAPELCO")) {
    return <form className="rt-crew-fields" action={area === "ESPECIAL" ? setSpecialDriverAction : setChapelcoDriverAction}>
      <strong>{unit.vehicle.label}</strong>{fields}
    </form>;
  }

  const action = area === "RUTA" ? saveScheduleCrewAction : area === "AEROPUERTO" ? assignVehicleAction
    : area === "CHAPELCO" ? assignChapelcoVehicle : addSpecialVehicleAction;
  return <FleetAssignmentForm action={action}>
    {area === "RUTA" && <input type="hidden" name="kind" value={unit?.extra ? "EXTRA" : "PRIMARY"} />}
    {area === "AEROPUERTO" && <>
      <input type="hidden" name="flightId" value={assignment.serviceId} />
      <input type="hidden" name="privateReservationId" value={assignment.privateReservationId ?? ""} />
      <input type="hidden" name="assignmentId" value={unit?.id ?? ""} />
      <input type="hidden" name="previousDriverId" value={unit?.driver?.id ?? ""} />
      <input type="hidden" name="previousVehicleId" value={unit?.vehicle.id ?? ""} />
    </>}
    {area === "CHAPELCO" && <>
      <input type="hidden" name="routeId" value={assignment.serviceId} />
      <input type="hidden" name="serviceDate" value={firstDay} />
      <input type="hidden" name="ascentSlot" value={assignment.ascentSlot} />
    </>}
    {area === "ESPECIAL" && <>
      <input type="hidden" name="tripId" value={assignment.serviceId} />
      <input type="hidden" name="startDay" value={firstDay} />
      <input type="hidden" name="endDay" value={lastDay} />
      <label>Desde · {dayLabel(firstDay)}<input name="from" type="time" required defaultValue={movement.start === null ? "08:00" : clock.format(movement.start)} /></label>
      <label>Hasta · {dayLabel(lastDay)}<input name="to" type="time" required defaultValue={movement.end === null ? "18:00" : clock.format(movement.end)} /></label>
    </>}
    {unit && area === "AEROPUERTO" && !assignment.privateReservationId ? <>
      <strong>{unit.vehicle.label}</strong><input type="hidden" name="vehicleId" value={unit.vehicle.id} />
    </> : <label>Nave<select aria-label="Nave" name="vehicleId" required defaultValue={unit?.vehicle.id ?? ""}>
      <option value="" disabled>Elegir nave…</option>
      {unit && !options.vehicles.some(v => v.id === unit.vehicle.id) && <option value={unit.vehicle.id}>{unit.vehicle.label} (inactiva)</option>}
      {options.vehicles.filter(v => v.id === unit?.vehicle.id || !assignment.units.some(u => u.vehicle.id === v.id)).map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
    </select></label>}
    {fields}
  </FleetAssignmentForm>;
}

export function MapDepartures({ movements, options, hour }: { movements: MapMovement[]; options: CrewOptions; hour: string }) {
  const [editing, setEditing] = useState("");
  return <aside className="rt-panel rt-departures" aria-label="Salidas del día">
    <h3>Salidas del día <span>{movements.length}</span></h3>
    {movements.length === 0 ? <p className="rt-empty">Sin salidas para este día.</p> : <ol className="rt-service-list">
      {movements.map(m => {
        const assignment = m.assignment;
        const editable = assignment && (m.area !== "RUTA" || options.canEditRoutes);
        return <li key={m.id} className="rt-service">
          <strong>{m.start === null ? "Sin hora" : clock.format(m.start)} · <Link prefetch={false} href={m.href}>{m.title}</Link></strong>
          {(m.from || m.to) && m.area !== "RUTA" && <span>{m.from?.name ?? "Origen por precisar"} → {m.to?.name ?? "Destino por precisar"}</span>}
          {assignment?.units.length ? assignment.units.map(unit => <small key={unit.id}>{unit.vehicle.label} · {unit.driver?.label ?? "Sin chofer"}</small>)
            : <small>{m.partiallyAssigned ? "Asignación parcial" : "Sin nave asignada"}</small>}
          {editable && <button className="text-button" type="button" aria-expanded={editing === m.id} onClick={() => setEditing(editing === m.id ? "" : m.id)}>
            {editing === m.id ? "Cerrar" : "Asignar nave y chofer"}
          </button>}
          {m.area === "RUTA" && !options.canEditRoutes && <small>La asignación de rutas la hace un administrador.</small>}
          {editable && editing === m.id && <div className="rt-crew">
            {assignment.units.map(unit => <CrewEditor key={unit.id + ":" + (unit.driver?.id ?? "") + ":" + unit.vehicle.id} movement={m} assignment={assignment} unit={unit} options={options} hour={hour} />)}
            {assignment.units.length > 0 && (m.area === "ESPECIAL" || m.area === "AEROPUERTO") && <details>
              <summary>Sumar otra nave</summary>
              <CrewEditor movement={m} assignment={assignment} options={options} hour={hour} />
            </details>}
            {assignment.units.length === 0 && <CrewEditor movement={m} assignment={assignment} options={options} hour={hour} />}
          </div>}
        </li>;
      })}
    </ol>}
  </aside>;
}
