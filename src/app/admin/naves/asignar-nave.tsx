import { TemporalField } from "@/components/temporal/temporal-field";
import Link from "next/link";
import { ServiceCrewModal, type CrewOptions } from "@/components/asignar-flota/service-crew-modal";
import type { MapMovement } from "@/lib/operations/route-map";

const AREA: Record<string, string> = { RUTA: "Ruta", AEROPUERTO: "Aeropuerto", ESPECIAL: "Viaje especial", CHAPELCO: "Chapelco" };

const hora = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false
});

/**
 * Asignación desde una nave: en vez de un panel global de «servicios sin nave», cada fila abre
 * los servicios que todavía no tienen unidad y el selector arranca con esa nave elegida.
 */
export function AsignarNave({
  vehicleId,
  nombre,
  movements,
  options,
  hour,
  fecha,
  returnTo
}: {
  vehicleId: string;
  nombre: string;
  movements: MapMovement[];
  options: CrewOptions;
  hour: string;
  fecha: string;
  returnTo: string;
}) {
  return (
    <section className="naves-asignar" id={`asignar-${vehicleId}`} aria-label={`Asignar ${nombre} a un servicio`}>
      <div className="naves-asignar-head">
        <div>
          <strong>Asignar {nombre}</strong>
          <p>Servicios del día que todavía no tienen nave. El selector ya trae esta unidad; elegí el chofer y guardá.</p>
        </div>
        <div className="naves-asignar-acciones">
          <form action="/admin/naves" method="get">
            <input type="hidden" name="asignar" value={vehicleId} />
            <TemporalField label="Día" kind="date" name="fecha" defaultValue={fecha} />
            <button className="ghost-button" type="submit">Ver otro día</button>
          </form>
          <Link className="ghost-button" href={`/admin/naves?fecha=${fecha}#flota`}>Cerrar</Link>
        </div>
      </div>

      {movements.length === 0 ? (
        <p className="naves-vacio">No hay servicios sin nave para {fecha}. Probá otro día o revisá Salidas del día.</p>
      ) : (
        <ol className="naves-asignar-lista">
          {movements.map((movement) => {
            const assignment = movement.assignment;
            if (!assignment) return null;
            return (
              <li key={movement.id} className="naves-asignar-servicio">
                <div className="naves-asignar-servicio-datos">
                  <span className="naves-asignar-area">{AREA[movement.area]}</span>
                  <strong>{movement.start ? `${hora.format(movement.start)} · ` : ""}{movement.title}</strong>
                  {(movement.from || movement.to) && (
                    <span>{movement.from?.name ?? "Origen por precisar"} → {movement.to?.name ?? "Destino por precisar"}</span>
                  )}
                </div>
                <ServiceCrewModal
                  movement={movement}
                  assignment={assignment}
                  options={options}
                  hour={hour}
                  returnTo={returnTo}
                  initialVehicleId={vehicleId}
                  trigger="Asignar esta nave"
                  triggerClassName="button"
                />
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
