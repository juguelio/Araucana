"use client";

import { startTransition, useActionState } from "react";
import { cambiarTurno } from "./turno-actions";

export function TurnoForm({ id, accion, personas, moneda }: {
  id: string; accion: "entregar" | "recibir" | "cancelar"; personas?: {id: string; nombre: string}[]; moneda: string;
}) {
  const [error, action, pending] = useActionState(cambiarTurno, "");
  return <form className="admin-form-grid" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="accion" value={accion} />
    {accion === "entregar" && <label>Moneda del efectivo<select name="moneda" defaultValue={moneda}><option>ARS</option><option>USD</option></select></label>}
    {personas && <label>Recibe el turno<select name="recibe" required defaultValue="">
      <option value="">Elegir persona</option>{personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
    </select></label>}
    {accion !== "cancelar" && <>
      <label>Efectivo contado{accion === "recibir" && ` (${moneda})`}<input name="monto" required inputMode="decimal" placeholder="0,00" /></label>
      <label>Observación<input name="nota" maxLength={500} /></label>
    </>}
    {error && <p role="alert">{error}</p>}
    <div><button className={accion === "cancelar" ? "ghost-button" : "button"} disabled={pending}>
      {accion === "entregar" ? "Entregar caja" : accion === "recibir" ? "Confirmar recepción" : "Cancelar entrega"}
    </button></div>
  </form>;
}
