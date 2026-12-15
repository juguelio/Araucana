"use client";

import { useId, useRef, useState, useTransition } from "react";
import { AvisoCarga } from "./caja-en-vivo";
import { CurrencyField } from "@/components/currency-field";
import type { DatosCaja } from "./data";
import { corregirMovimiento, registrarMovimiento, registrarMovimientoAdministrativo } from "./movimiento-action";
import { formatearImportes } from "./presentacion";
import s from "./caja.module.css";

type Props = { fecha: string; moneda?: "ARS" | "USD"; pendiente?: boolean; movimiento?: never } | { movimiento: DatosCaja["movimientosCaja"][number]; fecha?: never; moneda?: never; pendiente?: never };

export function MovimientoForm({ fecha, moneda, movimiento: actual, pendiente }: Props) {
  const [original, setOriginal] = useState(actual);
  const movimiento = original ?? actual;
  const administrativa = moneda !== undefined;
  const registrar = administrativa ? registrarMovimientoAdministrativo : registrarMovimiento;
  const dialog = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const [tipo, setTipo] = useState("Ingreso");
  const [id, setId] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [anular, setAnular] = useState(false);
  function abrir(opcion: string) {
    setConfirmacion("");
    setOriginal(actual);
    setError("");
    setTipo(actual ? (actual.amountCents > 0 ? "Ingreso" : "Egreso") : opcion);
    setAnular(opcion === "Anular");
    setId(crypto.randomUUID());
    dialog.current?.showModal();
  }

  if (pendiente && !id) return null;
  return <div className={movimiento ? s.correcciones : s.acciones}>
    {movimiento ? <>
      <button type="button" aria-haspopup="dialog" onClick={() => abrir("Editar")}>Editar</button>
      <button type="button" aria-haspopup="dialog" onClick={() => abrir("Anular")}>Anular</button>
    </> : !pendiente && ["Ingreso", "Egreso"].map(opcion => <button key={opcion} className={s.movimiento} data-tipo={opcion} type="button"
      aria-haspopup="dialog" onClick={() => abrir(opcion)}><span aria-hidden="true">{opcion === "Ingreso" ? "+" : "−"}</span>{opcion}</button>)}
    {confirmacion && <span role="status" className={s.confirmacion}>{confirmacion}</span>}
    <dialog ref={dialog} onClose={() => setId("")} className={s.dialogo} aria-labelledby={titulo} onCancel={e => { if (pending) e.preventDefault(); }}>
      <h2 id={titulo}>{movimiento ? (anular ? "Anular movimiento" : "Editar movimiento") : tipo + " de efectivo"}{administrativa && " en caja administrativa"}</h2>
      {movimiento ? <>
        {anular && <p>{tipo} de {formatearImportes(movimiento.currency)(Math.abs(movimiento.amountCents))} · {movimiento.reason}</p>}
        <p>{anular ? "Se conservará el movimiento original, pero ya no contará en el saldo." : "Los cambios quedarán registrados en auditoría."}</p>
      </> : administrativa ? <p>El movimiento se registra a tu nombre en el saldo de {moneda}.</p> : <p>{tipo === "Ingreso" ? "Registrá dinero que entra, como un aporte para cambio." : "Registrá dinero que sale, como un retiro para depositar."} Si ya cargaste el cobro o el gasto, no lo repitas acá.</p>}
      {pendiente ? <p role="alert">Hay una entrega pendiente. Esperá a que se reciba o se cancele.</p>
        : !administrativa && fecha && id && <AvisoCarga key={"aviso-" + id} fecha={fecha} tipo={tipo} />}
      <form key={id} className={`admin-form-grid ${s.formMovimiento}`} onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        start(async () => {
          try {
            const aviso = movimiento
              ? await corregirMovimiento(movimiento, anular ? "anular" : "editar", data)
              : await registrar(data);
            if (aviso) setError(aviso);
            else {
              dialog.current?.close();
              if (administrativa) setConfirmacion(tipo + " registrado en " + moneda + ".");
            }
          } catch {
            setError("No se pudo confirmar. Revisá los movimientos y el estado del mes antes de reintentar.");
          }
        });
      }}>
        {!anular && <>
          {movimiento ? <label>Tipo<select name="tipo" defaultValue={tipo}><option>Ingreso</option><option>Egreso</option></select></label> : <>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="tipo" value={tipo} />
            <input type="hidden" name="fecha" value={fecha} />
          </>}
          {administrativa ? <input type="hidden" name="currency" value={moneda} />
            : <CurrencyField label="Moneda" name="currency" defaultValue={movimiento?.currency} required />}
          <label>Importe<input name="importe" inputMode="decimal" required placeholder="0,00" autoComplete="off"
            defaultValue={movimiento && (Math.abs(movimiento.amountCents) / 100).toFixed(2).replace(".", ",")} /></label>
          <label>Motivo<input required name="reason" maxLength={250} defaultValue={movimiento?.reason} /></label>
        </>}
        {movimiento && <label>Motivo de la corrección<input name="motivoCorreccion" required maxLength={250} /></label>}
        {error && <p role="alert">{error}</p>}
        <div className={s.acciones}>
          <button type="button" className="ghost-button" disabled={pending} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button className="button" disabled={pending || pendiente}>{anular ? "Confirmar anulación" : movimiento ? "Guardar cambios" : "Confirmar " + tipo.toLowerCase()}</button>
        </div>
      </form>
    </dialog>
  </div>;
}