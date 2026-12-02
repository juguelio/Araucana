import Link from "next/link";
import type { ReactNode } from "react";
import { statuses } from "@/lib/special-trips/data";
import type { readTripCalendarFilters } from "./semana/data";

export function TripCalendarFilters({ path, clearHref, filters, vehicles, children }: {
  path: string;
  clearHref: string;
  filters: ReturnType<typeof readTripCalendarFilters>;
  vehicles: { id: string; name: string }[];
  children: ReactNode;
}) {
  return (
    <form action={path} className="admin-form-grid plain-card admin-section">
      {children}
      <label>Cliente, destino o contacto<input name="q" type="search" defaultValue={filters.q} placeholder="Buscar…" /></label>
      <label>Estado<select name="estado" defaultValue={filters.status}>
        <option value="">Todos</option>
        {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Nave<select name="nave" defaultValue={filters.vehicleId}>
        <option value="">Todas</option>
        {vehicles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <div className="inline-actions">
        <button className="ghost-button" type="submit">Filtrar</button>
        {filters.q || filters.status || filters.vehicleId ? <Link href={clearHref}>Limpiar filtros</Link> : null}
      </div>
    </form>
  );
}
