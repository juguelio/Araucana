"use client";

import { useState, useTransition } from "react";
import { guardarFormaDePagoAction } from "@/app/admin/aeropuerto/orden-de-servicio/ver/payment-method-actions";
import { CurrencyField } from "./currency-field";
import { parseReservationPrice } from "@/lib/booking/admin-price";
import { FormaDePagoOrden } from "./forma-de-pago-orden";
import { MEDIOS_DE_COBRO_DEL_CHOFER, MEDIOS_DE_PAGO_NOMBRES, esMedioDePago, normalizarMedioDePago } from "@/lib/booking/payment-methods";

type Pago = Parameters<typeof guardarFormaDePagoAction>[0];
type Props = Omit<Pago, "method"> & { nombre: string; metodo: string };

export function FormaDePagoEditable({ destino, operation, nombre, metodo, amountCents, currency }: Props) {
  const [pendiente, startTransition] = useTransition();
  const [resultado, setEstado] = useState<{ error?: string; ok?: string; metodo: string; operation: Pago["operation"] } | null>(null);
  const estado = resultado?.metodo === metodo && resultado.operation === operation ? resultado : null;
  const [paymentCurrency, setPaymentCurrency] = useState<"ARS" | "USD" | undefined>();
  const [paymentAmount, setPaymentAmount] = useState("");
  const [draft, setDraft] = useState<Pago["method"] | null>(null);
  // Un cambio remoto invalida sólo el borrador de este pasajero.
  const firma = JSON.stringify(["code" in destino ? destino.code : destino.reservationId, operation, metodo, amountCents, currency]);
  const [firmaVista, setFirmaVista] = useState(firma);
  if (firmaVista !== firma) {
    setFirmaVista(firma);
    setDraft(null);
    setPaymentCurrency(undefined);
    setPaymentAmount("");
    if (!estado) setEstado(null);
  }
  const valor = normalizarMedioDePago(metodo) ?? metodo;
  const elegido = draft ?? valor;
  const registrar = operation === "register";
  const medios = "token" in destino ? MEDIOS_DE_COBRO_DEL_CHOFER : MEDIOS_DE_PAGO_NOMBRES;
  const metodoValido = medios.some(nombre => nombre === elegido);
  const moneda = paymentCurrency ?? currency;
  const distinta = moneda !== currency;
  const recibido = distinta ? parseReservationPrice(paymentAmount) : null;
  const puedeGuardar = registrar ? metodoValido && (!distinta || Boolean(recibido)) : elegido !== valor && (metodoValido || elegido === "");
  return (
    <>
      <span className="orden-forma-pago-editor no-print">
        <select aria-label={`Forma de pago de ${nombre}`} value={registrar && !metodoValido ? "" : elegido} disabled={pendiente}
          onChange={(evento) => { setDraft(evento.target.value as Pago["method"]); setEstado(null); }}>
          <option value="">Sin indicar</option>
          {medios.map((nombre) => <option key={nombre} value={nombre}>{nombre}</option>)}
          {!registrar && valor && !esMedioDePago(valor) ? <option value={valor}>{valor}</option> : null}
        </select>
        {registrar && <CurrencyField label={`Moneda recibida de ${nombre}`} compact value={moneda} disabled={pendiente}
          onValueChange={value => {
            if (value === "ARS" || value === "USD") setPaymentCurrency(value);
            setEstado(null);
          }} />}
        {registrar && distinta && <input aria-label={`Importe recibido de ${nombre} en ${moneda}`} inputMode="decimal"
          value={paymentAmount} disabled={pendiente} onChange={event => setPaymentAmount(event.target.value)} />}
        <button type="button" disabled={pendiente || !puedeGuardar}
          onClick={() => startTransition(async () => {
            const respuesta = await guardarFormaDePagoAction({ destino, operation, previousMethod: metodo, amountCents, currency, paymentCurrency, paymentAmountCents: recibido ?? undefined, method: elegido as Pago["method"] });
            if (respuesta.ok) setDraft(null);
            setEstado({ ...respuesta, metodo: respuesta.ok ? elegido : metodo, operation: respuesta.ok ? "edit" : operation });
          })}>{registrar ? "Registrar cobro" : "Guardar método"}</button>
        {pendiente ? <small role="status">Guardando…</small>
          : estado ? <small role={estado.error ? "alert" : "status"}>{estado.error ?? estado.ok}</small> : null}
      </span>
      <span className="orden-forma-pago-impresa"><FormaDePagoOrden metodo={metodo} /></span>
    </>
  );
}
