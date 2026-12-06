"use client";

import { useState, useTransition } from "react";
import { guardarFormaDePagoAction } from "@/app/admin/aeropuerto/orden-de-servicio/ver/payment-method-actions";
import { FormaDePagoOrden } from "./forma-de-pago-orden";

type Pago = Parameters<typeof guardarFormaDePagoAction>[0];
type Props = Omit<Pago, "method"> & { nombre: string; metodo: string };

export function FormaDePagoEditable({ destino, operation, nombre, metodo, amountCents, currency }: Props) {
  const [pendiente, startTransition] = useTransition();
  const [estado, setEstado] = useState<{ error?: string; ok?: string } | null>(null);
  const [draft, setDraft] = useState<Pago["method"] | null>(null);
  const normalizado = metodo.trim().toLowerCase();
  const valor = ["efectivo", "ef"].includes(normalizado) ? "Efectivo" : ["transferencia", "tr"].includes(normalizado) ? "Transferencia" : metodo;
  const elegido = draft ?? valor;
  const registrar = operation === "register";
  const metodoValido = elegido === "Efectivo" || elegido === "Transferencia";
  const puedeGuardar = registrar ? metodoValido : elegido !== valor && (metodoValido || elegido === "");
  return (
    <>
      <span className="orden-forma-pago-editor no-print">
        <select aria-label={`Forma de pago de ${nombre}`} value={elegido} disabled={pendiente}
          onChange={(evento) => { setDraft(evento.target.value as Pago["method"]); setEstado(null); }}>
          <option value="">Sin indicar</option>
          <option value="Efectivo">Efectivo</option>
          <option value="Transferencia">Transferencia</option>
          {valor && valor !== "Efectivo" && valor !== "Transferencia" ? <option value={valor}>{valor}</option> : null}
        </select>
        <button type="button" disabled={pendiente || !puedeGuardar}
          onClick={() => startTransition(async () => {
            const respuesta = await guardarFormaDePagoAction({ destino, operation, amountCents, currency, method: elegido as Pago["method"] });
            if (respuesta.ok) setDraft(null);
            setEstado(respuesta);
          })}>{registrar ? "Registrar cobro" : "Guardar método"}</button>
        {pendiente ? <small role="status">Guardando…</small>
          : estado ? <small role={estado.error ? "alert" : "status"}>{estado.error ?? estado.ok}</small> : null}
      </span>
      <span className="orden-forma-pago-impresa"><FormaDePagoOrden metodo={metodo} /></span>
    </>
  );
}
