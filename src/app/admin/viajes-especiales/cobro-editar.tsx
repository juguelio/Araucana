"use client";

import { FormaDePagoCampo } from "@/components/forma-de-pago-campo";
import { TemporalField } from "@/components/temporal/temporal-field";

import { startTransition, useActionState } from "react";
import { paymentKinds } from "@/lib/special-trips/data";
import { editarCobroAction, type TripFormResult } from "./actions";
import { ImporteDelCobro } from "./importe-del-cobro";
import styles from "./trip-form.module.css";

type Cobro = {
  id?: string;
  date: string;
  amount: string;
  currency?: string;
  appliedAmount?: string;
  note?: string;
  method?: string;
  kind?: "DEPOSIT" | "PAYMENT";
};

/**
 * Corregir un cobro ya cargado sin salir de la pantalla (7-dic). Es el mismo formulario del alta: si
 * hubiera dos caminos distintos, el que corregía no sabría que la moneda y las validaciones son las
 * mismas. Se abre plegado debajo del cobro para que la lista siga siendo legible.
 */
export function CobroEditar({ tripId, cobro, currency, cuenta }: {
  tripId: string;
  cobro: Cobro;
  currency: string;
  cuenta?: string;
}) {
  const action = editarCobroAction.bind(null, tripId, cobro.id ?? "", cuenta);
  const [state, dispatch, pending] = useActionState(action, {} as TripFormResult);

  return (
    <details className={styles.quickPayment}>
      <summary>Editar</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => dispatch(data));
      }}>
        <fieldset className="admin-form-grid" disabled={pending}>
          <label>Tipo de cobro
            <select name="kind" defaultValue={cobro.kind ?? "PAYMENT"}>
              {Object.entries(paymentKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
            </select>
          </label>
          <TemporalField label="Fecha" kind="date" name="date" required defaultValue={cobro.date} />
          <ImporteDelCobro currency={currency} receivedCurrency={cobro.currency} amount={cobro.amount} appliedAmount={cobro.appliedAmount} />
          <FormaDePagoCampo defaultValue={cobro.method} />
          <label>Referencia<input name="note" maxLength={500} defaultValue={cobro.note ?? ""} /></label>
          {state.error && <p className="form-alert error span-2" role="alert">{state.error}</p>}
          <button className="button span-2" type="submit">{pending ? "Guardando…" : "Guardar cambios"}</button>
        </fieldset>
      </form>
    </details>
  );
}
