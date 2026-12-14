"use client";

import { startTransition, useActionState, useId, useRef, useState } from "react";
import { cambiarTurno } from "./turno-actions";
import s from "./caja.module.css";

type Persona = { id: string; nombre: string };

export function CerrarCaja({ id, personas }: { id: string; personas: Persona[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const [abierto, setAbierto] = useState(false);
  return <>
    <button className="button" type="button" aria-haspopup="dialog" onClick={() => {
      setAbierto(true);
      dialog.current?.showModal();
    }}>Cerrar caja</button>
    <dialog ref={dialog} aria-labelledby={titulo} className={s.dialogo} onClose={() => setAbierto(false)}>
      <h2 id={titulo}>Cerrar caja</h2>
      <p>Contá el efectivo y elegí quién lo recibe. Al confirmar, se cerrará tu sesión.</p>
      {abierto && <TurnoForm id={id} accion="entregar" monedas={["ARS", "USD"]} personas={personas} volver={() => dialog.current?.close()} />}
    </dialog>
  </>;
}

export function TurnoForm({ id, accion, personas, monedas, volver }: {
  id: string; accion: "tomar" | "entregar" | "recibir" | "cancelar"; personas?: Persona[]; monedas: string[]; volver?: () => void;
}) {
  const [error, action, pending] = useActionState(cambiarTurno, "");
  return <form className="admin-form-grid" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="accion" value={accion} />
    {personas && <label>Quién recibe la caja<select name="recibe" required defaultValue="">
      <option value="">Elegir persona</option>{personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
    </select></label>}
    {(accion === "entregar" || accion === "recibir") && <>
      <div className={s.recuento}>{monedas.map(m => <label key={m}>{m === "USD" ? "Dólares" : "Pesos"} contados ({m})
        <input name={m} required inputMode="decimal" placeholder="0,00" autoComplete="off" />
      </label>)}</div>
      <label>Observación<input name="nota" maxLength={500} /></label>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className={s.acciones}>
      {volver && <button className="ghost-button" type="button" onClick={volver} disabled={pending}>Volver</button>}
      <button className={accion === "cancelar" ? "ghost-button" : "button"} disabled={pending}>
        {accion === "tomar" ? "Tomar caja" : accion === "entregar" ? "Confirmar cierre y salir" : accion === "recibir" ? "Confirmar recepción" : "Cancelar entrega"}
      </button>
    </div>
  </form>;
}
