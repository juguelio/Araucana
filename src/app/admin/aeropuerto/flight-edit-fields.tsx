import { reliableEstimate } from "@/lib/airport/data-quality";
import { TemporalField } from "@/components/temporal/temporal-field";
import { FLIGHT_STATUSES, statusLabel } from "@/lib/airport/flights";
import { localInput } from "@/lib/special-trips/data";

type FlightEditFieldsProps = {
  flight: { id: string; status: string; source?: string; estimatedAt: Date | null; updatedAt: Date };
};

export function FlightEditFields({ flight }: FlightEditFieldsProps) {
  const estimada = reliableEstimate(flight);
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
    <TemporalField label="Fecha y hora estimada (opcional)" kind="datetime-local" name="estimatedAt" defaultValue={estimada ? localInput(estimada) : ""} />
  </>;
}
