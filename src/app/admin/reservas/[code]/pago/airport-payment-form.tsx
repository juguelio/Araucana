"use client";

import Link from "next/link";
import { useActionState } from "react";
import { initialAdminFormState, type AdminFormState } from "../../../form-state";
import { CampoComprobante } from "../../campo-comprobante";
import styles from "./payment.module.css";

export function AirportPaymentForm({ action, reservationCount, hasReceipt, backPath }: {
  action: (state: AdminFormState, form: FormData) => Promise<AdminFormState>;
  reservationCount: number;
  hasReceipt: boolean;
  backPath: string;
}) {
  const [state, submit, pending] = useActionState(action, initialAdminFormState);

  return (
    <form className={styles.fields} action={submit}>
      <div className={styles.method}><span>Forma de pago</span><strong>Transferencia bancaria</strong></div>
      <label><span>Referencia <small>(opcional)</small></span><input name="reference" maxLength={120} disabled={pending} /></label>
      {!hasReceipt && <CampoComprobante label="Comprobante de transferencia (opcional)" />}
      {state.message && <p role="alert" className={styles.error}>{state.message}</p>}
      <div className={styles.actions}>
        <Link className="ghost-button" href={backPath}>Cambiar reservas</Link>
        <button className="button" type="submit" disabled={pending}>
          {pending ? "Registrando…" : reservationCount === 2 ? "Confirmar ambas reservas" : `Confirmar ${reservationCount} reservas`}
        </button>
      </div>
    </form>
  );
}
