"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, type ReactNode } from "react";
import type { AdminReservationRowDto } from "@/lib/booking/types";
import { RowModal } from "./row-modal";
import { reservationNotice } from "./notices";

const CambiarVuelo = dynamic(() => import("./cambiar-vuelo").then(mod => mod.CambiarVuelo), {
  loading: () => <p role="status">Cargando el selector de vuelos…</p>
});

type Props = {
  version?: string;
  code: string;
  flightNumber: string | null;
  transfer: AdminReservationRowDto["airportTransfer"];
  time?: string | null;
  estimated?: boolean;
  cancelled: boolean;
  subtitle: string;
  listQuery: string;
  children: ReactNode;
};

export function VueloDeFila({ version, code, flightNumber, transfer, time, estimated, cancelled, subtitle, listQuery, children }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const toggle = useCallback((next: boolean) => {
    if (next) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(next);
    if (!next) opener.current?.focus();
  }, []);
  const arrival = transfer?.direction === "ARRIVAL";
  const direction = arrival ? "Llegada a CPC (IN)" : "Salida de CPC (OUT)";
  const number = flightNumber || "Sin vuelo";
  const hour = <>{time || "—"}{estimated && <small className="reservas-fila-extra">Estimada</small>}</>;
  const flight = <>
    {transfer && <svg className="reservas-vuelo-icono" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" stroke="none" d={arrival
        ? "m20.34 15.85-16.57-4.44V6.23l1.45.39.93 2.32 4.97 1.33V1.99l1.93.52 2.76 9.02 5.31 1.42a1.5 1.5 0 0 1-.78 2.9Z"
        : "m2.5 15.5 1.55-.42 2.32.93 4.98-1.34L5.8 6.85l1.93-.52 7.94 7.15 5.31-1.42a1.5 1.5 0 0 1 .78 2.9L5.19 19.4Z"} />
      <path d="M3 22h18" />
    </svg>}
    {number}
  </>;
  if (cancelled || !transfer) return <>
    <span className="reservas-fila-hora">{hour}</span>
    <div className="reservas-fila-viaje">
      <span className="reservas-vuelo-numero" title={transfer ? direction : undefined}>
        {transfer && <span className="sr-only">{direction} </span>}{flight}
      </span>
      {children}
    </div>
  </>;
  const label = `Cambiar vuelo${flightNumber ? ` ${flightNumber}` : ""} · ${direction}`;
  return <>
    <button type="button" className="reservas-fila-hora reservas-vuelo-boton" aria-haspopup="dialog"
      aria-expanded={open} aria-label={`${time || "Sin hora"} · ${label}`} title={label}
      onClick={() => toggle(true)}>{hour}</button>
    <div className="reservas-fila-viaje">
      <RowModal trigger={flight} triggerLabel={label} triggerClassName="reservas-vuelo-numero reservas-vuelo-boton"
        eyebrow="Traslado al aeropuerto" title="Cambiar vuelo" subtitle={`${subtitle} · ${flightNumber ? `Vuelo actual ${flightNumber}` : "Sin vuelo asignado"}`} modalClassName="reservas-modal-vuelo"
        open={open} onOpenChange={toggle}>
        <CambiarVuelo version={version} code={code} transfer={transfer} onSaved={() => {
          toggle(false);
          router.replace(reservationNotice("/admin/reservas", "Cambios guardados.", listQuery), { scroll: false });
        }} />
      </RowModal>
      {children}
    </div>
  </>;
}
