"use client";

import { useActionState } from "react";
import { AdminFormAlert, AdminSubmitButton } from "../../form-ui";
import { initialAdminFormState, type AdminFormState } from "../../form-state";

type Accion = (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;

/**
 * Subida del extracto. El archivo se lee en el servidor: acá sólo viaja el multipart, así que un
 * OFX de 2 MB no pasa por el cliente.
 */
export function FormularioDeExtracto({ action }: { action: Accion }) {
  const [state, formAction] = useActionState(action, initialAdminFormState);

  return (
    <form action={formAction} className="banco-subida">
      <label>
        <span>Extracto</span>
        <input type="file" name="archivo" accept=".ofx,.csv,.txt,text/csv" required />
      </label>
      <label>
        <span>Cuenta (opcional)</span>
        <input type="text" name="cuenta" placeholder="Caja de ahorro $ · Galicia" maxLength={80} />
      </label>
      <AdminSubmitButton>Subir extracto</AdminSubmitButton>
      <p className="muted banco-subida-ayuda">
        OFX del homebanking o CSV con columnas de fecha e importe (o débito y crédito). Reimportar el mismo
        archivo no duplica movimientos.
      </p>
      <AdminFormAlert state={state} />
    </form>
  );
}
