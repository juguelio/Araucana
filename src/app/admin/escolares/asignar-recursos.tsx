"use client";

import { CrewDraft, type CrewPair } from "@/components/asignar-flota/crew-draft";
import type { ChoferOpcion, NaveOpcion } from "@/components/asignar-flota/selector-nave-chofer";
import type { EstadoDeOpcion } from "@/lib/fleet/ocupacion";
import { assignSchoolRunResources } from "./actions";

/**
 * «Asignar» desde la tabla de Concesiones: el mismo selector de nave y chofer que usan Aeropuerto,
 * Naves en vivo y Servicio público, sin salir del día. El servidor vuelve a validar unidad y chofer
 * activos y deja auditoría; acá sólo se arma el formulario.
 */
export function AsignarRecursosConcesion({
  id,
  titulo,
  extraUnits,
  fecha,
  revision,
  returnTo,
  naves,
  choferes,
  naveActual,
  choferActual,
  trigger,
  triggerClassName = "pill school-assign-trigger",
  ocupacionNaves,
  ocupacionChoferes
}: {
  id: string;
  titulo: string;
  subtitulo: string; extraUnits: CrewPair[];
  fecha: string;
  revision: number;
  returnTo: string;
  naves: NaveOpcion[];
  choferes: ChoferOpcion[];
  naveActual: string;
  choferActual: string;
  trigger: string;
  triggerClassName?: string;
  /** Qué naves y choferes están en otro servicio a ese horario (Concesiones y el resto del día). */
  ocupacionNaves?: Record<string, EstadoDeOpcion>;
  ocupacionChoferes?: Record<string, EstadoDeOpcion>;
}) {
  return <CrewDraft key={revision} title={titulo} trigger={trigger} triggerClassName={triggerClassName} naves={naves} choferes={choferes}
    initial={[...(naveActual || choferActual ? [{ vehicleId: naveActual, driverId: choferActual }] : []), ...extraUnits]}
    action={assignSchoolRunResources} fields={{ id, fecha, revision: String(revision), returnTo }}
    ocupacionNaves={ocupacionNaves} ocupacionChoferes={ocupacionChoferes} />;
}
