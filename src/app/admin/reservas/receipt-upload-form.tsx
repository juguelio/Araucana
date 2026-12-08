"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { CampoComprobante } from "./campo-comprobante";
import { uploadReceiptFromAdminAction, type AdminReceiptState } from "./receipt-actions";

const inicial: AdminReceiptState = { ok: false, message: "" };

function Enviar() {
  const { pending } = useFormStatus();
  return (
    <button className="button" type="submit" disabled={pending}>
      {pending ? "Subiendo…" : "Subir comprobante"}
    </button>
  );
}

/** Formulario del modal «Comprobante»: el error o la confirmación quedan dentro del modal. */
export function ReceiptUploadForm({ code, replace, documentacion = false }: { code: string; replace: boolean; documentacion?: boolean }) {
  const [state, action] = useActionState(uploadReceiptFromAdminAction, inicial);
  return (
    <form className="reservas-modal-form reservas-adjuntar" action={action}>
      <input type="hidden" name="code" value={code} />
      <CampoComprobante label={replace ? "Reemplazar comprobante" : "Archivo del comprobante"} limiteMB={documentacion ? 4 : undefined} required />
      {state.message ? (
        <p className={state.ok ? "reservas-modal-ok" : "error"} role={state.ok ? "status" : "alert"}>
          {state.message}
        </p>
      ) : null}
      <Enviar />
    </form>
  );
}
