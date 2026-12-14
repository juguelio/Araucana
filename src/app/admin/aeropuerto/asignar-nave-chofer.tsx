"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ServiceCrewLoader } from "@/components/asignar-flota/service-crew-button";
import { RowModal } from "../reservas/row-modal";
import styles from "./vistas.module.css";

type Vuelo = { id: string; label: string };

export function AsignarNaveChofer({ nombre, choferId, naveId, vuelos }: {
  nombre: string; choferId?: string; naveId?: string; vuelos: Vuelo[];
}) {
  const query = useSearchParams();
  if (!vuelos.length) return null;
  return <RowModal trigger="Asignar nave" triggerLabel={`Asignar nave · ${nombre}`}
    triggerClassName={styles.asignar} modalClassName="asignar-flota-modal aero-combi-modal"
    eyebrow="Asignar nave" title={nombre} closeKey={query.toString()}>
    <ElegirVuelo vuelos={vuelos} choferId={choferId} naveId={naveId} />
  </RowModal>;
}

function ElegirVuelo({ vuelos, choferId, naveId }: { vuelos: Vuelo[]; choferId?: string; naveId?: string }) {
  const [id, setId] = useState(vuelos.length === 1 ? vuelos[0].id : "");
  return <>
    <label className={styles.vuelo}>Vuelo
      <select value={id} onChange={event => setId(event.target.value)}>
        <option value="">Elegí un arribo o una partida</option>
        {vuelos.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
      </select>
    </label>
    {id && <ServiceCrewLoader key={id} kind="AEROPUERTO" id={id} initialDriverId={choferId} initialVehicleId={naveId} />}
  </>;
}
