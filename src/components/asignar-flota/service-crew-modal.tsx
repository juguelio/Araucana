"use client";

import { TemporalField } from "@/components/temporal/temporal-field";
import { useState } from "react";
import type { MapAssignment, MapCrewUnit, MapMovement } from "@/lib/operations/route-map";
import { FleetAssignmentForm } from "@/app/admin/fleet-assignment-form";
import { assignVehicleAction } from "@/app/admin/aeropuerto/actions";
import { assignChapelcoVehicle } from "@/app/admin/chapelco/actions";
import { addBoardUnitAction, addSpecialVehicleAction, saveScheduleCrewAction, setChapelcoDriverAction, setSpecialDriverAction } from "@/app/admin/salidas-del-dia/actions";
import { RowModal } from "@/app/admin/reservas/row-modal";
import { SelectorNaveYChofer, type ChoferOpcion, type NaveOpcion } from "@/components/asignar-flota/selector-nave-chofer";
import { butacasParaAeropuerto } from "@/lib/airport/capacity";
import { dayRange } from "@/lib/operations/day-board";
import { ocupacionEnVentana, type Ocupacion } from "@/lib/fleet/ocupacion";
import "@/app/admin/aeropuerto/combi-modal.css";

export type CrewOptions = {
  vehicles: NaveOpcion[];
  drivers: ChoferOpcion[];
  canEditRoutes: boolean;
  occupations: Ocupacion[];
  firstDay: string;
  lastDay: string;
};
const dateFormat = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (day: string) => dateFormat.format(new Date(day));
const clock = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function CrewEditor({ movement, assignment, unit, options, hour, returnTo, initialVehicleId }: {
  movement: FleetService; assignment: MapAssignment; unit?: MapCrewUnit; options: CrewOptions; hour?: string; returnTo?: string; initialVehicleId?: string;
}) {
  const { area, firstDay, lastDay } = movement;
  const [from, setFrom] = useState(movement.start === null ? "08:00" : clock.format(movement.start));
  const [to, setTo] = useState(movement.end === null ? "18:00" : clock.format(movement.end));
  const driverOnly = Boolean(unit && (area === "CHAPELCO" || area === "ESPECIAL"));
  const fixedVehicle = driverOnly || (unit && area === "AEROPUERTO" && !assignment.privateReservationId);
  const vehicles = options.vehicles.filter(v => v.id === unit?.vehicle.id || (!fixedVehicle && !assignment.units.some(u => u.vehicle.id === v.id)));
  if (unit && !vehicles.some(v => v.id === unit.vehicle.id)) {
    vehicles.push({ id: unit.vehicle.id, name: `${unit.vehicle.label} (inactiva)`, internalNumber: null, licensePlate: null });
  }
  const drivers = unit?.driver && !options.drivers.some(d => d.id === unit.driver?.id)
    ? [...options.drivers, { ...unit.driver, label: `${unit.driver.label} (inactivo)`, email: "" }] : options.drivers;
  let start = movement.start;
  let end = movement.end;
  if (area === "CHAPELCO") {
    const day = dayRange(firstDay);
    start = day.from.getTime();
    end = day.to.getTime();
  } else if (area === "ESPECIAL") {
    if (unit) {
      const duty = options.occupations.find(o => o.clave === `viaje:${assignment.serviceId}` && o.assignmentId === unit.id);
      start = duty?.desde.getTime() ?? null;
      end = duty?.hasta.getTime() ?? null;
    } else {
      start = Date.parse(`${firstDay}T${from}:00-03:00`);
      end = Date.parse(`${lastDay}T${to}:00-03:00`);
    }
  }
  const window = start !== null && end !== null && end > start
    && start >= dayRange(options.firstDay).from.getTime() && end <= dayRange(options.lastDay).to.getTime()
    ? { desde: new Date(start), hasta: new Date(end) } : null;
  // Las combis compartidas pueden estar asignadas a varios vuelos de la misma recorrida.
  const occupations = options.occupations.filter(o => {
    if (area === "RUTA") return o.clave !== `salida:${assignment.serviceId}`;
    if (!unit || !o.vehicleIds.includes(unit.vehicle.id)) return true;
    if (area === "ESPECIAL") return o.assignmentId !== unit.id;
    if (area === "CHAPELCO") return o.clave !== `chapelco:${unit.id}`;
    if (assignment.privateReservationId) return o.clave !== `privada:${unit.id}`;
    return !assignment.sharedFlightIds?.some(id => o.clave.startsWith(`vuelo:${id}:`));
  });
  if (area === "RUTA") {
    const schedule = options.occupations.find(o => o.clave === `salida:${assignment.serviceId}`);
    const otherUnits = assignment.units.filter(other => other.id !== unit?.id);
    if (schedule && otherUnits.length) {
      occupations.push({
        ...schedule,
        vehicleIds: otherUnits.map(other => other.vehicle.id),
        driverIds: otherUnits.flatMap(other => other.driver ? [other.driver.id] : [])
      });
    }
  }
  const fields = <>
    <input type="hidden" name="fleetReturn" value={returnTo ?? ""} />
    <input type="hidden" name="volver" value="tablero" />
    <input type="hidden" name="vista" value={hour ? "mapa" : ""} />
    <input type="hidden" name="date" value={firstDay} />
    <input type="hidden" name="hora" value={hour ?? ""} />
    <input type="hidden" name="id" value={unit?.id ?? assignment.serviceId} />
    <SelectorNaveYChofer
      servicio={movement.title}
      naves={area === "AEROPUERTO" ? vehicles.map(v => ({ ...v, seats: v.seats === undefined ? undefined : butacasParaAeropuerto(v.seats) })) : vehicles}
      choferes={drivers}
      naveActual={unit?.vehicle.id}
      initialNave={initialVehicleId}
      choferActual={unit?.driver?.id}
      ocupacionNaves={window ? ocupacionEnVentana(occupations, "nave", window) : undefined}
      ocupacionChoferes={window ? ocupacionEnVentana(occupations, "chofer", window) : undefined}
      seatsLabel={area === "AEROPUERTO" ? "lugares para aeropuerto" : "lugares"}
      boton="Guardar asignación"
    />
  </>;

  if (driverOnly) {
    return <form action={area === "ESPECIAL" ? setSpecialDriverAction : setChapelcoDriverAction}>
      {fields}
    </form>;
  }

  const action = area === "RUTA" ? (unit ? saveScheduleCrewAction : addBoardUnitAction) : area === "AEROPUERTO" ? assignVehicleAction
    : area === "CHAPELCO" ? assignChapelcoVehicle : addSpecialVehicleAction;
  return <FleetAssignmentForm action={action}>
    {area === "RUTA" && <input type="hidden" name="scheduleId" value={assignment.serviceId} />}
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
      {assignment.descent && <input type="hidden" name="descent" value="1" />}
      <input type="hidden" name="ascentSlot" value={assignment.ascentSlot} />
    </>}
    {area === "ESPECIAL" && <>
      <input type="hidden" name="tripId" value={assignment.serviceId} />
      <input type="hidden" name="startDay" value={firstDay} />
      <input type="hidden" name="endDay" value={lastDay} />
      <div className="rt-assignment-hours">
        <TemporalField label={<>Desde · {dayLabel(firstDay)}</>} name="from" kind="time" required value={from} onValueChange={setFrom} />
        <TemporalField label={<>Hasta · {dayLabel(lastDay)}</>} name="to" kind="time" required value={to} onValueChange={setTo} />
      </div>
    </>}
    {fields}
  </FleetAssignmentForm>;
}

export type FleetService = Pick<MapMovement, "area" | "title" | "start" | "end" | "firstDay" | "lastDay">;

export function ServiceCrewModal({ movement: m, assignment, options, hour, returnTo, trigger = "Asignar nave y chofer", triggerClassName = "ghost-button", initialVehicleId }: {
  movement: FleetService; assignment: MapAssignment; options: CrewOptions; hour?: string; returnTo?: string;
  trigger?: string; triggerClassName?: string; initialVehicleId?: string;
}) {
  return <RowModal
    trigger={trigger}
    triggerLabel={`${trigger} · ${m.title}`}
    triggerClassName={triggerClassName}
    modalClassName="asignar-flota-modal aero-combi-modal"
    eyebrow="Asignar nave y chofer"
    title={m.title}
    subtitle={`${dayLabel(m.firstDay)} · ${m.start === null ? "Sin hora" : clock.format(m.start)}`}
    closeKey={JSON.stringify(assignment.units)}
  >
    <ServiceCrewFields movement={m} assignment={assignment} options={options} hour={hour} returnTo={returnTo} initialVehicleId={initialVehicleId} />
  </RowModal>;
}

export function ServiceCrewFields({ movement: m, assignment, options, hour, returnTo, initialVehicleId }: {
  movement: FleetService; assignment: MapAssignment; options: CrewOptions; hour?: string; returnTo?: string; initialVehicleId?: string;
}) {
  return <>
    {assignment.units.map(unit => {
      const editor = <CrewEditor key={unit.id} movement={m} assignment={assignment} unit={unit} options={options} hour={hour} returnTo={returnTo} initialVehicleId={initialVehicleId} />;
      return assignment.units.length === 1 ? editor : <details key={unit.id} className="aero-editar-nave">
        <summary>{unit.vehicle.label} · {unit.driver?.label ?? "Sin chofer"}</summary>{editor}
      </details>;
    })}
    {assignment.units.length > 0 && <details className="aero-editar-nave">
      <summary>Sumar otra nave</summary>
      <CrewEditor movement={m} assignment={assignment} options={options} hour={hour} returnTo={returnTo} initialVehicleId={initialVehicleId} />
    </details>}
    {assignment.units.length === 0 && <CrewEditor movement={m} assignment={assignment} options={options} hour={hour} returnTo={returnTo} initialVehicleId={initialVehicleId} />}
  </>;
}
