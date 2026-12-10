"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { MonedaDelCobro } from "@/components/moneda-del-cobro";
import { FormaDePagoCampo } from "@/components/forma-de-pago-campo";
import { manageReservationAction } from "../actions";
import { CampoComprobante } from "../campo-comprobante";
import { uploadReceiptFromAdminAction } from "../receipt-actions";

function Acciones({ adjuntar }: { adjuntar?: (data: FormData) => void }) {
  const { pending } = useFormStatus();
  return <div className="ficha-botones reservation-edit-wide">
    <button className="button" disabled={pending} type="submit">Registrar pago</button>
    {adjuntar && <button className="ghost-button" disabled={pending} type="submit" formAction={adjuntar} formNoValidate>Solo adjuntar comprobante</button>}
  </div>;
}

/**
 * Registrar un pago recibido (efectivo, transferencia…) de una reserva: lo usan la página `/pago`
 * y la edición de la reserva. Al guardar vuelve al detalle con el aviso.
 */
export function RegistrarPagoForm({ code, total, totalCents, currency, cobros, soloArchivo = false, mostrarArchivo = true, tarjetas = false }: {
  code: string; total?: string; totalCents: number; currency: string; cobros?: string; soloArchivo?: boolean; mostrarArchivo?: boolean; tarjetas?: boolean;
}) {
  const [state, adjuntar, pending] = useActionState(uploadReceiptFromAdminAction, { ok: false, message: "" });
  return (
      <form className="admin-form-grid ficha-registrar" action={manageReservationAction}>
        {total && <p className="reservation-edit-wide muted">Registrá el pago cuando hayas recibido el total de <strong>{total}</strong>.</p>}
        <input type="hidden" name="code" value={code} />
        {cobros && <input type="hidden" name="cobros" value={cobros} />}
        <input type="hidden" name="expectedTotalCents" value={totalCents} />
        <input type="hidden" name="operation" value="payment" />
        <MonedaDelCobro currency={currency} />
        <FormaDePagoCampo tarjetas={tarjetas} disabled={pending} />
        <label>Referencia (opcional)<input name="reference" maxLength={120} disabled={pending} /></label>
        {mostrarArchivo && <CampoComprobante label="Comprobante (opcional)" />}
        {state.message && <p className="reservation-edit-wide" role={state.ok ? "status" : "alert"}>{state.message}</p>}
        <Acciones adjuntar={soloArchivo ? adjuntar : undefined} />
      </form>
  );
}
