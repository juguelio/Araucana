"use client";

import { useId, useRef, useState, useTransition } from "react";
import { registrarMovimiento } from "./movimiento-action";
import s from "./caja.module.css";

export function MovimientoForm({ fecha }: { fecha: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const [tipo, setTipo] = useState("Ingreso");
  const [id, setId] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return <div className={s.acciones}>
    {["Ingreso", "Egreso"].map(opcion => <button key={opcion} className={s.movimiento} data-tipo={opcion} type="button"
      aria-haspopup="dialog" onClick={() => {
        setError("");
        setTipo(opcion);
        setId(crypto.randomUUID());
        dialog.current?.showModal();
      }}><span aria-hidden="true">{opcion === "Ingreso" ? "+" : "−"}</span>{opcion}</button>)}
    <dialog ref={dialog} className={s.dialogo} aria-labelledby={titulo} onCancel={e => { if (pending) e.preventDefault(); }}>
      <h2 id={titulo}>{tipo} de efectivo</h2>
      <p>{tipo === "Ingreso" ? "Registrá dinero que entra, como un aporte para cambio." : "Registrá dinero que sale, como un retiro para depositar."} Si ya cargaste el cobro o el gasto, no lo repitas acá.</p>
      <form key={id} className="admin-form-grid" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        start(async () => {
          try {
            const aviso = await registrarMovimiento(data);
            if (aviso) setError(aviso);
            else dialog.current?.close();
          } catch {
            setError("No se pudo confirmar. Revisá los movimientos y el estado del mes antes de reintentar.");
          }
        });
      }}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="tipo" value={tipo} />
        <input type="hidden" name="fecha" value={fecha} />
        <div className={s.recuento}>
          <label>Moneda<select name="currency"><option value="ARS">Pesos (ARS)</option><option value="USD">Dólares (USD)</option></select></label>
          <label>Importe<input name="importe" inputMode="decimal" required placeholder="0,00" autoComplete="off" /></label>
        </div>
        <label>Motivo<input required name="reason" maxLength={250} /></label>
        {error && <p role="alert">{error}</p>}
        <div className={s.acciones}>
          <button type="button" className="ghost-button" disabled={pending} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button className="button" disabled={pending}>Confirmar {tipo.toLowerCase()}</button>
        </div>
      </form>
    </dialog>
  </div>;
}
