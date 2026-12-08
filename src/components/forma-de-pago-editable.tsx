"use client";

import { useState, useTransition } from "react";
import { guardarFormaDePagoAction } from "@/app/admin/aeropuerto/orden-de-servicio/ver/payment-method-actions";
import { FormaDePagoOrden } from "./forma-de-pago-orden";
import { MEDIOS_DE_COBRO_EN_ORDEN, MEDIOS_DE_PAGO_NOMBRES, esCobroEnOrden, esMedioDePago, normalizarMedioDePago } from "@/lib/booking/payment-methods";

type Pago = Parameters<typeof guardarFormaDePagoAction>[0];
type Props = Omit<Pago, "method"> & { nombre: string; metodo: string };

export function FormaDePagoEditable({ destino, operation, nombre, metodo, amountCents, currency }: Props) {
  const [pendiente, startTransition] = useTransition();
  const [estado, setEstado] = useState<{ error?: string; ok?: string } | null>(null);
  const [draft, setDraft] = useState<Pago["method"] | null>(null);
  const valor = normalizarMedioDePago(metodo) ?? metodo;
  const elegido = draft ?? valor;
  const registrar = operation === "register";
  const metodoValido = esMedioDePago(elegido);
  const medios = registrar ? MEDIOS_DE_COBRO_EN_ORDEN : MEDIOS_DE_PAGO_NOMBRES;
  const puedeGuardar = registrar ? esCobroEnOrden(elegido) : elegido !== valor && (metodoValido || elegido === "");
  return (
    <>
      <span className="orden-forma-pago-editor no-print">
        <select aria-label={`Forma de pago de ${nombre}`} value={registrar && !esCobroEnOrden(elegido) ? "" : elegido} disabled={pendiente}
          onChange={(evento) => { setDraft(evento.target.value as Pago["method"]); setEstado(null); }}>
          <option value="">Sin indicar</option>
          {medios.map((nombre) => <option key={nombre} value={nombre}>{nombre}</option>)}
          {!registrar && valor && !esMedioDePago(valor) ? <option value={valor}>{valor}</option> : null}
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
