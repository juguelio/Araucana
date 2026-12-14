"use client";

import { useId, useRef, useState, useTransition } from "react";
import { AvisoCarga } from "./caja-en-vivo";
import type { DatosCaja } from "./data";
import { corregirMovimiento, registrarMovimiento } from "./movimiento-action";
import { formatearImportes } from "./presentacion";
import s from "./caja.module.css";

type Props = { fecha: string; pendiente?: boolean; movimiento?: never } | { movimiento: DatosCaja["movimientosCaja"][number]; fecha?: never; pendiente?: never };

export function MovimientoForm({ fecha, movimiento: actual, pendiente }: Props) {
  const [original, setOriginal] = useState(actual);
  const movimiento = original ?? actual;
  const dialog = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const [tipo, setTipo] = useState("Ingreso");
  const [id, setId] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [borrar, setBorrar] = useState(false);
  function abrir(opcion: string) {
    setOriginal(actual);
    setError("");
    setTipo(actual ? (actual.amountCents > 0 ? "Ingreso" : "Egreso") : opcion);
    setBorrar(opcion === "Borrar");
    setId(crypto.randomUUID());
    dialog.current?.showModal();
  }

  if (pendiente && !id) return null;
  return <div className={movimiento ? s.correcciones : s.acciones}>
    {movimiento ? <>
      <button type="button" aria-haspopup="dialog" onClick={() => abrir("Editar")}>Editar</button>
      <button type="button" aria-haspopup="dialog" onClick={() => abrir("Borrar")}>Borrar</button>
    </> : !pendiente && ["Ingreso", "Egreso"].map(opcion => <button key={opcion} className={s.movimiento} data-tipo={opcion} type="button"
      aria-haspopup="dialog" onClick={() => abrir(opcion)}><span aria-hidden="true">{opcion === "Ingreso" ? "+" : "−"}</span>{opcion}</button>)}
    <dialog ref={dialog} onClose={() => setId("")} className={s.dialogo} aria-labelledby={titulo} onCancel={e => { if (pending) e.preventDefault(); }}>
      <h2 id={titulo}>{movimiento ? (borrar ? "Borrar movimiento" : "Editar movimiento") : tipo + " de efectivo"}</h2>
      {movimiento ? <>
        {borrar && <p>{tipo} de {formatearImportes(movimiento.currency)(Math.abs(movimiento.amountCents))} · {movimiento.reason}</p>}
        <p>{borrar ? "El borrado quedará registrado en auditoría y no se puede deshacer." : "Los cambios quedarán registrados en auditoría."}</p>
      </> : <p>{tipo === "Ingreso" ? "Registrá dinero que entra, como un aporte para cambio." : "Registrá dinero que sale, como un retiro para depositar."} Si ya cargaste el cobro o el gasto, no lo repitas acá.</p>}
      {pendiente ? <p role="alert">Hay una entrega pendiente. Esperá a que se reciba o se cancele.</p>
        : fecha && id && <AvisoCarga key={"aviso-" + id} fecha={fecha} tipo={tipo} />}
      <form key={id} className="admin-form-grid" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        start(async () => {
          try {
            const aviso = movimiento
              ? await corregirMovimiento(movimiento, borrar ? "borrar" : "editar", data)
              : await registrarMovimiento(data);
            if (aviso) setError(aviso);
            else dialog.current?.close();
          } catch {
            setError("No se pudo confirmar. Revisá los movimientos y el estado del mes antes de reintentar.");
          }
        });
      }}>
        {!borrar && <>
          {movimiento ? <label>Tipo<select name="tipo" defaultValue={tipo}><option>Ingreso</option><option>Egreso</option></select></label> : <>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="tipo" value={tipo} />
            <input type="hidden" name="fecha" value={fecha} />
          </>}
          <div className={s.recuento}>
            <label>Moneda<select name="currency" defaultValue={movimiento?.currency}><option value="ARS">Pesos (ARS)</option><option value="USD">Dólares (USD)</option></select></label>
            <label>Importe<input name="importe" inputMode="decimal" required placeholder="0,00" autoComplete="off"
              defaultValue={movimiento && (Math.abs(movimiento.amountCents) / 100).toFixed(2).replace(".", ",")} /></label>
          </div>
          <label>Motivo<input required name="reason" maxLength={250} defaultValue={movimiento?.reason} /></label>
        </>}
        {error && <p role="alert">{error}</p>}
        <div className={s.acciones}>
          <button type="button" className="ghost-button" disabled={pending} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button className="button" disabled={pending || pendiente}>{borrar ? "Confirmar borrado" : movimiento ? "Guardar cambios" : "Confirmar " + tipo.toLowerCase()}</button>
        </div>
      </form>
    </dialog>
  </div>;
}
