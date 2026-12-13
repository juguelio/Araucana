import Link from "next/link";
import { vehicleLabel } from "@/lib/booking/schedule-vehicle";
import type { ReviewScope } from "@/lib/traveler/review-scope";
import { type CrewLine, type Driver, type Vehicle } from "@/lib/traveler/review-crew";
import { guardarEquipoExcursion } from "./actions";
type Unit = { driver: Driver | null; vehicle: Vehicle | null };

export function Equipo({ lines, missing }: { lines: CrewLine[]; missing?: string }) {
  if (!lines.length) return <div className="sv-crew"><small>{missing ?? "Chofer y camioneta sin registrar"}</small></div>;
  return <div className="sv-crew">{lines.map((line, i) => <div key={i}><small>{line.source}</small>
    <span><b>Chofer</b> {line.driverId ? <Link href={`/admin/choferes/${line.driverId}/actividad#resenas`}>{line.driver}</Link> : "Sin registrar"}</span>
    <span><b>Camioneta</b> {line.vehicleId ? <Link href={`/admin/naves/${line.vehicleId}#resenas`}>{line.vehicle}</Link> : "Sin registrar"}</span></div>)}</div>;
}

export function EditarEquipo({ bookingId, unit, drivers, vehicles, view, attended, page, buscar, scope }: {
  bookingId: string; unit: Unit; drivers: Driver[]; vehicles: Vehicle[]; view: string; attended: boolean; page: number; buscar: string; scope?: ReviewScope;
}) {
  return <details className="sv-edit-crew"><summary>{unit.driver || unit.vehicle ? "Corregir equipo" : "Registrar equipo"}</summary>
    <form action={guardarEquipoExcursion}>
      <input type="hidden" name="reserva" value={bookingId} />
      <input type="hidden" name="choferAnterior" value={unit.driver?.id ?? ""} />
      <input type="hidden" name="naveAnterior" value={unit.vehicle?.id ?? ""} />
      <input type="hidden" name="vista" value={view} /><input type="hidden" name="atendidas" value={attended ? "1" : ""} />
      <input type="hidden" name="buscar" value={buscar} />
      {scope && <><input type="hidden" name="tipo" value={scope.kind} /><input type="hidden" name="ficha" value={scope.id} /></>}
      <input type="hidden" name="pagina" value={page} />
      <label>Chofer de la reserva<select name="chofer" defaultValue={unit.driver?.id ?? ""}><option value="">Sin registrar</option>
        {drivers.map(d => <option key={d.id} value={d.id}>{d.name || d.email}</option>)}</select></label>
      <label>Camioneta de la reserva<select name="nave" defaultValue={unit.vehicle?.id ?? ""}><option value="">Sin registrar</option>
        {vehicles.map(v => <option key={v.id} value={v.id}>{vehicleLabel(v)}</option>)}</select></label>
      <button className="ghost-button">Guardar equipo</button>
    </form></details>;
}
