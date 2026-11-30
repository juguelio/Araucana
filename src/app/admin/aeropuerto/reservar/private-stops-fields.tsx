"use client";

import "./private-transfer.css";
import { PrivatePlacesEditor } from "./private-places-editor";
import type { PrivateStop } from "@/lib/airport/private-transfer";
import { privatePassengerCount } from "@/lib/airport/private-transfer";

export type PrivateVehicleOption = { id: string; name: string; seats: number };

export function PrivateStopsFields({ stops, direction, disabled, onChange, vehicles, vehicleId, onVehicle }: {
  direction: "ARRIVAL" | "DEPARTURE";
  disabled: boolean;
  stops: PrivateStop[];
  onChange: (stops: PrivateStop[]) => void;
  vehicles: PrivateVehicleOption[];
  vehicleId: string;
  onVehicle?: (id: string) => void;
}) {
  const total = privatePassengerCount(stops);
  return <>
    <PrivatePlacesEditor stops={stops} direction={direction} disabled={disabled} onChange={onChange} />
    {onVehicle && <PrivateVehicleField total={total} vehicles={vehicles} vehicleId={vehicleId} onVehicle={onVehicle} />}
  </>;
}

export function PrivateVehicleField({ total, vehicles, vehicleId, onVehicle }: {
  total: number; vehicles: PrivateVehicleOption[]; vehicleId: string; onVehicle: (id: string) => void;
}) {
  return <label>Nave exclusiva
    <select aria-label="Nave exclusiva" value={vehicleId} onChange={event => onVehicle(event.target.value)}>
      <option value="">Pendiente de asignación</option>
      {vehicles.filter(v => v.seats >= total || v.id === vehicleId).map(v => <option key={v.id} value={v.id}>{v.name} · {v.seats} lugares</option>)}
    </select>
  </label>;
}
