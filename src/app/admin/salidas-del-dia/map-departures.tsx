"use client";

import Link from "next/link";
import type { MapMovement } from "@/lib/operations/route-map";
import { ServiceCrewModal, type CrewOptions } from "@/components/asignar-flota/service-crew-modal";
import { TripCancellation } from "../viajes-especiales/trip-cancellation";
export type { CrewOptions } from "@/components/asignar-flota/service-crew-modal";

const clock = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

type Props = {
  movements: MapMovement[];
  options: CrewOptions;
  hour: string;
  returnTo?: string;
  highlightedId?: string;
  onHover?: (id: string | null) => void;
  onKeyboardFocus?: (id: string | null) => void;
};

export function MapDepartures({ movements, options, hour, returnTo, highlightedId, onHover, onKeyboardFocus }: Props) {
  return <aside className="rt-panel rt-departures" aria-label="Salidas del día">
    <h3>Salidas del día <span>{movements.length}</span></h3>
    {movements.length === 0 ? <p className="rt-empty">Sin salidas para este día.</p> : <ol className="rt-service-list">
      {movements.map(m => {
        const assignment = m.assignment;
        const editable = assignment && (m.area !== "RUTA" || options.canEditRoutes);
        return <li key={m.id} className="rt-service" data-highlighted={m.id === highlightedId || undefined}
          onMouseEnter={onHover && (() => onHover(m.id))}
          onMouseLeave={onHover && (() => onHover(null))}
          onFocus={onKeyboardFocus && (e => onKeyboardFocus(e.target.matches(":focus-visible") ? m.id : null))}
          onBlur={onKeyboardFocus && (e => { if (!e.currentTarget.contains(e.relatedTarget)) onKeyboardFocus(null); })}>
          <strong>{m.start === null ? "Sin hora" : clock.format(m.start)} · <Link prefetch={false} href={m.href}>{m.title}</Link></strong>
          {(m.from || m.to) && m.area !== "RUTA" && <span>{m.from?.name ?? "Origen por precisar"} → {m.to?.name ?? "Destino por precisar"}</span>}
          {assignment?.units.length ? assignment.units.map(unit => <small key={unit.id}>{unit.vehicle.label} · {unit.driver?.label ?? "Sin chofer"}</small>)
            : <small>{m.partiallyAssigned ? "Asignación parcial" : "Sin nave asignada"}</small>}
          {editable && <div className="inline-actions">
            <ServiceCrewModal movement={m} assignment={assignment} options={options} hour={hour} returnTo={returnTo} triggerClassName="text-button" />
            {m.area === "ESPECIAL" && m.specialTripVersion && <TripCancellation tripId={assignment.serviceId} version={m.specialTripVersion} client={m.title} className="text-button" />}
          </div>}
          {m.area === "RUTA" && !options.canEditRoutes && <small>La asignación de rutas la hace un administrador.</small>}
        </li>;
      })}
    </ol>}
  </aside>;
}
