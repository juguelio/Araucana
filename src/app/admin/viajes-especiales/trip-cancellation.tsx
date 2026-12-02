"use client";

import { useActionState, useState } from "react";
import { MAX_CANCELLATION_REASON } from "@/lib/special-trips/data";
import { cancelTrip, type TripFormResult } from "./actions";
import styles from "./trip-form.module.css";

export function CancellationReasonField({ initialReason }: { initialReason?: string | null }) {
  const [reason, setReason] = useState(initialReason ?? "");
  return <label className="span-2">Motivo de cancelación
    <textarea name="cancellationReason" required maxLength={MAX_CANCELLATION_REASON}
      value={reason} onChange={(event) => setReason(event.target.value)} />
  </label>;
}

export function TripCancellation({ tripId, version }: { tripId: string; version: string }) {
  const [state, action, pending] = useActionState(cancelTrip.bind(null, tripId, version), {} as TripFormResult);
  return <details className={styles.quickPayment}>
    <summary>Cancelar viaje</summary>
    <form action={action}>
      <fieldset className="admin-form-grid" disabled={pending}>
        <CancellationReasonField />
        {state.error && <p role="alert" className="form-alert error span-2">{state.error}</p>}
        <button type="submit" className="ghost-button span-2">{pending ? "Cancelando…" : "Confirmar cancelación"}</button>
      </fieldset>
    </form>
  </details>;
}
