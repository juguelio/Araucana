"use client";

import { useActionState, useState } from "react";
import { MAX_CANCELLATION_REASON } from "@/lib/special-trips/data";
import { cancelTrip, type TripFormResult } from "./actions";
import { RowModal } from "../reservas/row-modal";

export function CancellationReasonField({ initialReason }: { initialReason?: string | null }) {
  const [reason, setReason] = useState(initialReason ?? "");
  return <label className="span-2">Motivo de cancelación
    <textarea name="cancellationReason" required maxLength={MAX_CANCELLATION_REASON}
      value={reason} onChange={(event) => setReason(event.target.value)} />
  </label>;
}

type TripProps = { tripId: string; version: string };

export function TripCancellation({ tripId, version, client, className = "ghost-button" }: TripProps & { client: string; className?: string }) {
  return <RowModal trigger="Cancelar viaje" triggerLabel={`Cancelar viaje · ${client}`}
    triggerClassName={className} eyebrow="Cancelar viaje" title={client}>
    <CancellationForm tripId={tripId} version={version} />
  </RowModal>;
}

function CancellationForm({ tripId, version }: TripProps) {
  const [state, action, pending] = useActionState(cancelTrip.bind(null, tripId, version), {} as TripFormResult);
  return <form action={action}>
    <fieldset className="reservas-modal-form" disabled={pending}>
      <CancellationReasonField />
      {state.error && <p role="alert" className="form-alert error">{state.error}</p>}
      <button type="submit" className="danger-button">{pending ? "Cancelando…" : "Confirmar cancelación"}</button>
    </fieldset>
  </form>;
}
