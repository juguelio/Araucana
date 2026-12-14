"use client";

import { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { RowModal } from "@/app/admin/reservas/row-modal";
import { loadServiceCrew } from "./load-service";

import { ServiceCrewFields } from "./service-crew-modal";
import { DraftFields } from "./crew-draft";
import { CombiDelVueloModal } from "@/app/admin/aeropuerto/combi-fields";
import { assignSchoolRunResources } from "@/app/admin/escolares/actions";

export type FleetKind = "RUTA" | "AEROPUERTO" | "CHAPELCO" | "CONCESION" | "ESPECIAL";

export function ServiceCrewLoader({ kind, id, privateId, day, initialVehicleId, initialDriverId }: {
  kind: FleetKind; id: string; day?: string; privateId?: string; initialVehicleId?: string; initialDriverId?: string;
}) {
  const [fields, setFields] = useState<Awaited<ReturnType<typeof loadServiceCrew>> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    loadServiceCrew(kind, id, location.pathname + location.search, privateId, day).then(result => {
      if (live) setFields(result);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [kind, id, privateId, day, attempt]);
  if (failed) return <p role="alert">No se pudieron cargar las asignaciones. <button type="button" onClick={() => { setFailed(false); retry(attempt + 1); }}>Reintentar</button></p>;
  if (!fields) return <p role="status">Cargando naves y choferes…</p>;
  if (fields.type === "error") return <p role="alert">{fields.message}</p>;
  if (fields.type === "school") return <DraftFields {...fields.props} action={assignSchoolRunResources} />;
  if (fields.type === "airport") return <CombiDelVueloModal {...fields.props} initialVehicleId={initialDriverId ? initialVehicleId : undefined} initialDriverId={initialDriverId} />;
  return <ServiceCrewFields {...fields.props} initialVehicleId={initialVehicleId} />;
}

/**
 * `open`/`onOpenChange`: abrirlo desde otro lado (el Panel lo abre al soltar un servicio sobre una nave).
 * Controlado, no se cierra solo al cambiar la URL: lo cierra quien lo abrió.
 * `initialVehicleId`: la nave que viene elegida (salidas, especiales y Chapelco; en aeropuerto y
 * escolares se elige en el selector de siempre).
 */
export function ServiceCrewButton({ kind, id, privateId, day, title, subtitle, trigger = "Asignar nave y chofer", className = "ghost-button", open, onOpenChange, initialVehicleId }: {
  kind: FleetKind; id: string; day?: string; privateId?: string; title: string; subtitle?: string; trigger?: string; className?: string;
  open?: boolean; onOpenChange?: (open: boolean) => void; initialVehicleId?: string;
}) {
  const query = useSearchParams();
  return <RowModal trigger={trigger} triggerLabel={`${trigger} · ${title}`} triggerClassName={className}
    modalClassName="asignar-flota-modal aero-combi-modal" eyebrow="Asignar nave y chofer" title={title}
    subtitle={subtitle} closeKey={open === undefined ? query.toString() : undefined} open={open} onOpenChange={onOpenChange}>
    <ServiceCrewLoader day={day} kind={kind} id={id} privateId={privateId} initialVehicleId={initialVehicleId} />
  </RowModal>;
}
