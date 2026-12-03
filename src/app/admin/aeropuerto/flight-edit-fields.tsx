import { FLIGHT_STATUSES, statusLabel } from "@/lib/airport/flights";
import { localInput } from "@/lib/special-trips/data";

type FlightEditFieldsProps = {
  flight: { id: string; status: string; estimatedAt: Date | null; updatedAt: Date };
};

export function FlightEditFields({ flight }: FlightEditFieldsProps) {
  return <>
    <input type="hidden" name="id" value={flight.id} />
    <input type="hidden" name="version" value={flight.updatedAt.toISOString()} />
    <label>Estado
      <select name="status" defaultValue={flight.status}>
        {!FLIGHT_STATUSES.some(({ code }) => code === flight.status) &&
          <option value={flight.status}>{statusLabel(flight.status)}</option>}
        {FLIGHT_STATUSES.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
      </select>
    </label>
    <label>Fecha y hora estimada (opcional)
      <input type="datetime-local" name="estimatedAt" defaultValue={flight.estimatedAt ? localInput(flight.estimatedAt) : ""} />
    </label>
  </>;
}
