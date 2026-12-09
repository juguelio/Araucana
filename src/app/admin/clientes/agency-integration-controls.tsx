"use client";

import { useActionState } from "react";
import { manageAgencyIntegration } from "./agency-integration-actions";

export function AgencyIntegrationControls({ agencyName, issued }: { agencyName: string; issued: string | null }) {
  const [result, action, pending] = useActionState(manageAgencyIntegration.bind(null, agencyName), { message: "" });
  return <>
    <h3>Token privado de la API</h3>
    <p>{issued ? "El token autoriza la API y el widget. Reemplazarlo o revocarlo cierra las sesiones del widget." : "Podés habilitar el servidor de la agencia emitiendo un token."}</p>
    <form action={action} className="form-actions">
      <button className="button" disabled={pending} name="accion" value="emitir">{issued ? "Reemplazar token" : "Emitir token"}</button>
      {issued && <button className="ghost-button" disabled={pending} name="accion" value="revocar">Revocar token</button>}
    </form>
    <p role="status">{result.message}</p>
    {result.token && <label>Token emitido<input readOnly autoComplete="off" value={result.token} onFocus={event => event.target.select()} /></label>}
  </>;
}
