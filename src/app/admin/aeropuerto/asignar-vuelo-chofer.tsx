"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { AirlineBadge } from "@/components/airline-badge";
import { ServiceCrewLoader } from "@/components/asignar-flota/service-crew-button";
import { IconoAvion } from "@/components/route-place-icons";
import { airlineName } from "@/lib/airport/airlines";
import { RowModal } from "../reservas/row-modal";
import styles from "./vistas.module.css";

type Vuelo = { id: string; numero: string; aerolinea: string | null; hora: string; arribo: boolean };

export function AsignarVueloChofer({ nombre, choferId, naveId, vuelos }: {
  nombre: string; choferId?: string; naveId?: string; vuelos: Vuelo[];
}) {
  const query = useSearchParams();
  if (!vuelos.length) return null;
  return <RowModal trigger={<><IconoAvion />Asignar</>} triggerLabel={choferId ? `Asignar vuelo a ${nombre}` : "Asignar vuelo sin chofer"}
    triggerClassName={styles.asignar} modalClassName="asignar-flota-modal aero-combi-modal"
    eyebrow="Asignar vuelo" title={nombre} closeKey={query.toString()}>
    <ElegirVuelo vuelos={vuelos} choferId={choferId} naveId={naveId} />
  </RowModal>;
}

function ElegirVuelo({ vuelos, choferId, naveId }: { vuelos: Vuelo[]; choferId?: string; naveId?: string }) {
  const [id, setId] = useState(vuelos.length === 1 ? vuelos[0].id : "");
  return <>
    <div className={styles.vuelos} role="group" aria-label="Vuelo" data-elegido={Boolean(id)}>
      {!id && <h3>Elegí un vuelo</h3>}
      {vuelos.map(v => {
        if (id && v.id !== id) return null;
        const sentido = v.arribo ? "IN · Arribo" : "OUT · Partida";
        const empresa = airlineName(v.aerolinea);
        return <button key={v.id} type="button" className={styles.vuelo} disabled={vuelos.length === 1}
          aria-label={[id && vuelos.length > 1 ? "Cambiar vuelo" : "", v.numero, empresa, v.hora, sentido].filter(Boolean).join(" · ")}
          onClick={() => setId(id ? "" : v.id)}>
          <AirlineBadge code={v.aerolinea} size={36} />
          <span className={styles.empresa}>
            <strong>{v.numero}</strong>
            {empresa && <small>{empresa}</small>}
          </span>
          <span className={styles.horario}>
            <strong>{v.hora}</strong>
            <small data-arribo={v.arribo}>{sentido}</small>
          </span>
          {id ? vuelos.length > 1 && <span className={styles.cambiar}>Cambiar</span> :
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>}
        </button>;
      })}
    </div>
    {id && <ServiceCrewLoader key={id} kind="AEROPUERTO" id={id} initialDriverId={choferId} initialVehicleId={naveId} />}
  </>;
}
