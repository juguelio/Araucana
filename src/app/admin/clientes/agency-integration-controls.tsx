"use client";

import { useActionState } from "react";
import { manageAgencyIntegration } from "./agency-integration-actions";

type Member = { id: string; user: { email: string; name: string | null } };
export function AgencyIntegrationControls({ agencyName, issued, members }: { agencyName: string; issued: string | null; members: Member[] }) {
  const [result, action, pending] = useActionState(manageAgencyIntegration.bind(null, agencyName), { message: "" });
  return <>
    <h3>Token privado de la API</h3>
    <p>{issued ? "El token está activo. Reemplazarlo invalida el anterior." : "Podés habilitar el servidor de la agencia emitiendo un token."}</p>
    <form action={action} className="form-actions">
      <button className="button" disabled={pending} name="accion" value="emitir">{issued ? "Reemplazar token" : "Emitir token"}</button>
      {issued && <button className="ghost-button" disabled={pending} name="accion" value="revocar">Revocar token</button>}
    </form>
    <p role="status">{result.message}</p>
    {result.token && <label>Token emitido<input readOnly autoComplete="off" value={result.token} onFocus={event => event.target.select()} /></label>}
    <h3>Responsables del widget</h3>
    {members.length > 0 && <ul>{members.map(({ id, user }) => <li key={id}>
      <form action={action} className="form-actions">
        <span>{user.name ? `${user.name} · ` : ""}{user.email}</span>
        <input type="hidden" name="responsable" value={id} />
        <button className="ghost-button" disabled={pending} name="accion" value="quitar" aria-label={`Quitar acceso a ${user.email}`}>Quitar acceso</button>
      </form>
    </li>)}</ul>}
    <form action={action} className="admin-form-grid">
      <label>Email del responsable<input type="email" required maxLength={254} name="email" /></label>
      <button className="ghost-button" disabled={pending} name="accion" value="autorizar">Habilitar responsable</button>
    </form>
  </>;
}
