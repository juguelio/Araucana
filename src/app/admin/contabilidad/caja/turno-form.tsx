"use client";

import { startTransition, useActionState, useId, useRef, useState } from "react";
import { normalizarImporteDeCobro, parseMoney } from "@/lib/special-trips/data";
import type { Efectivo } from "./efectivo";
import { formatearImportes } from "./presentacion";
import { cambiarTurno } from "./turno-actions";
import s from "./caja.module.css";

type Persona = { id: string; nombre: string };

type Cierre = { id: string; estimado: Efectivo; responsableId: string; otroResponsable: string | null };

export function CerrarCaja({ personas, ...cierre }: Cierre & { personas: Persona[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titulo = useId();
  const [inicio, setInicio] = useState<Cierre | null>(null);
  return <>
    <button className="button" type="button" aria-haspopup="dialog" onClick={() => {
      setInicio(cierre);
      dialog.current?.showModal();
    }}>Cerrar caja</button>
    <dialog ref={dialog} aria-labelledby={titulo} className={s.dialogo} onClose={() => setInicio(null)}>
      <h2 id={titulo}>Cerrar caja</h2>
      {inicio?.otroResponsable && <p>Vas a cerrar el turno de <strong>{inicio.otroResponsable}</strong>. El cierre quedará registrado a tu nombre.</p>}
      <p>Contá el efectivo y elegí quién lo recibe. Al confirmar, se cerrará tu sesión.</p>
      {inicio && <TurnoForm id={inicio.id} responsableId={inicio.responsableId} accion="entregar" estimado={inicio.estimado} monedas={["ARS", "USD"]} personas={personas} volver={() => dialog.current?.close()} />}
    </dialog>
  </>;
}

export function TurnoForm({ id, accion, personas, monedas, volver, estimado, responsableId }: {
  responsableId?: string; estimado?: Efectivo;
  id: string; accion: "tomar" | "entregar" | "recibir" | "cancelar"; personas?: Persona[]; monedas: string[]; volver?: () => void;
}) {
  const [conteo, contar] = useState<Record<string, string>>({});
  const [error, action, pending] = useActionState(cambiarTurno, "");
  return <form className="admin-form-grid" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }}>
    <input type="hidden" name="id" value={id} /><input type="hidden" name="accion" value={accion} />
    {responsableId && <input type="hidden" name="responsableId" value={responsableId} />}
    {personas && <label>Quién recibe la caja<select name="recibe" required defaultValue="">
      <option value="">Elegir persona</option>{personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
    </select></label>}
    {(accion === "entregar" || accion === "recibir") && <>
      <div className={s.recuento}>{monedas.map(m => {
        const esperado = estimado && (m === "ARS" || m === "USD") ? estimado[m] : undefined;
        const contado = parseMoney(normalizarImporteDeCobro(conteo[m] ?? ""));
        const diferencia = esperado !== undefined && contado !== null ? contado - esperado : null;
        const plata = formatearImportes(m);
        return <div key={m}>
          <label>{m === "USD" ? "Dólares" : "Pesos"} contados ({m})
            <input name={m} required inputMode="decimal" placeholder="0,00" autoComplete="off"
              onChange={e => contar({ ...conteo, [m]: e.target.value })} />
          </label>
          {esperado !== undefined && <div className={s.comparacion} aria-live="polite">
            <input type="hidden" name={"estimado" + m} value={esperado} />
            <small>Estimado {plata(esperado)}</small>
            {diferencia !== null && <strong data-tipo={diferencia ? "Egreso" : "Ingreso"}>
              {diferencia === 0 ? "Coincide" : (diferencia < 0 ? "Faltan " : "Sobran ") + plata(Math.abs(diferencia))}
            </strong>}
          </div>}
        </div>;
      })}</div>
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
