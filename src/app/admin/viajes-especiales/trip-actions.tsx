"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { MenuFila } from "@/components/admin-list/menu-fila";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { statuses } from "@/lib/special-trips/data";
import { RowModal } from "../reservas/row-modal";
import { changeTripStatus } from "./actions";
import { CancellationReasonField } from "./trip-cancellation";
import { specialTripsPath as base } from "./view";
import styles from "./trip-actions.module.css";

type Trip = {
  id: string;
  client: string;
  status: string;
  version: string;
  cancellationReason: string | null;
  subtitle: string;
  day?: string;
  compact?: boolean;
};

function StatusForm({ trip, cancel }: { trip: Trip; cancel: boolean }) {
  const [status, setStatus] = useState(cancel ? "CANCELLED" : trip.status);
  const [result, save, pending] = useActionState(changeTripStatus.bind(null, trip.id, trip.version), {});
  const cancelling = status === "CANCELLED";
  if (trip.status === "CANCELLED") {
    return <div className={styles.reason}>
      <strong>Motivo de cancelación</strong>
      <p>{trip.cancellationReason || "Sin motivo registrado"}</p>
      <small>Para reactivarlo, editá el viaje y revisá la disponibilidad de las naves.</small>
    </div>;
  }
  return <form onSubmit={event => {
    // El reset automático de un action vuelve el select a Pendiente incluso si falló la validación.
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => save(data));
  }}>
    <fieldset className={`reservas-modal-form ${styles.form}`} disabled={pending}>
      {cancel ? <input type="hidden" name="status" value="CANCELLED" /> : <label>Estado del viaje
        <select autoFocus name="status" value={status} onChange={event => setStatus(event.target.value)}>
          {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>}
      {cancelling && <CancellationReasonField />}
      {!pending && result.error && <p className="form-alert error" role="alert">{result.error}</p>}
      <button type="submit" className={cancelling ? "danger-button" : "button"} disabled={status === trip.status}>
        {pending ? "Guardando…" : cancelling ? "Confirmar cancelación" : "Guardar estado"}
      </button>
    </fieldset>
  </form>;
}

export function TripActions(trip: Trip) {
  // Un nuevo estado o una asignación renueva la versión y cierra el diálogo anterior.
  return <TripControls key={trip.version} trip={trip} />;
}

function TripControls({ trip }: { trip: Trip }) {
  const [dialog, setDialog] = useState<"status" | "cancel" | null>(null);
  const { client, status, id, compact } = trip;
  const label = statuses[status as keyof typeof statuses] ?? status;
  const path = `${base}/${id}`;
  const links = [
    ["Editar viaje", `${path}/editar`], ["Ver ficha", path],
    ["Voucher", `${path}/voucher`],
    ["Orden de servicio", `${path}/orden-de-servicio`], ["Ver cobros", `${path}#facturacion`]
  ];
  return <div className={styles.actions} data-compact={compact || undefined}>
    <RowModal open={dialog !== null} onOpenChange={open => setDialog(open ? "status" : null)}
      trigger={<span className={styles.badge} data-status={status}>{label}
        <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>}
      triggerLabel={`${label} · ${status === "CANCELLED" ? "Ver cancelación" : "Cambiar estado"} de ${client}`} triggerClassName={styles.trigger}
      eyebrow={dialog === "cancel" ? "Cancelar viaje" : "Estado y acciones"} title={client} subtitle={trip.subtitle}
      modalClassName={styles.modal}>
      <StatusForm trip={trip} cancel={dialog === "cancel"} />
      <div className={styles.links}>
        {links.map(([text, href]) => <Link key={href} href={href} prefetch={false}>{text}<span aria-hidden="true">›</span></Link>)}
      </div>
    </RowModal>
    {!compact && <MenuFila etiqueta={`Más opciones de ${client}`}>
      {links.slice(0, 2).map(([text, href]) => <Link key={href} className="menu-fila-item" href={href} prefetch={false}>{text}</Link>)}
      <button type="button" className="menu-fila-item" onClick={() => setDialog("status")}>
        {status === "CANCELLED" ? "Ver cancelación" : "Cambiar estado"}
      </button>
      {(status === "CONFIRMED" || status === "PENDING") && <ServiceCrewButton kind="ESPECIAL" id={id} day={trip.day}
        title={client} className="menu-fila-item" trigger="Naves y choferes" />}
      {links.slice(2).map(([text, href]) => <Link key={href} className="menu-fila-item" href={href} prefetch={false}>{text}</Link>)}
      {status !== "CANCELLED" && <button type="button" className="menu-fila-item menu-fila-peligro" onClick={() => setDialog("cancel")}>Cancelar viaje</button>}
    </MenuFila>}
  </div>;
}
