"use client";

import { TemporalField } from "@/components/temporal/temporal-field";
import { startTransition, useActionState, useState, type ReactNode } from "react";
import { airportNetUnitCents, currencies } from "@/lib/clients/agency-account";
import { useCloseAgencyModal } from "./agency-modal";
import type { AccountFormState } from "./agency-actions";
import { plata } from "./corporativos/formato";

type Action = (state: AccountFormState, data: FormData) => Promise<AccountFormState>;
type CatalogItem = { id: string; name: string };
export type BookingOption = { passengerCount: number; bookingMode: string; id: string; shortCode: string; currency: string; totalCents: number };

export function AccountForm({ action, submit, children }: { action: Action; submit: string; children: ReactNode }) {
  const close = useCloseAgencyModal();
  const [state, dispatch, busy] = useActionState(async (previous: AccountFormState, data: FormData) => {
    const result = await action(previous, data);
    if (result.saved) close?.();
    return result;
  }, {});
  return <form action={dispatch} className="admin-form-grid agencia-form" onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => dispatch(data));
  }}>
    {children}
    <div className="form-actions"><button className="button" disabled={busy}>{busy ? "Guardando…" : submit}</button><button className="ghost-button" type="button" disabled={busy} onClick={close}>Cancelar</button></div>
    {state.error && <p className="field-error" role="alert">{state.error}</p>}
    {state.saved && <p role="status">{state.saved}</p>}
  </form>;
}

export function CommissionInput({ bps }: { bps: number }) {
  return <label>Comisión (%)<input name="commission" type="number" min="0" max="100" step="0.01" required defaultValue={bps / 100} /></label>;
}

export function Collections({ agency, here = 0, there = 0, pendingWithAgency = false }: {
  agency: string; here?: number; there?: number; pendingWithAgency?: boolean;
}) {
  return <>
    <label>Cobrado por Araucana<input name="here" type="number" min="0" step="0.01" defaultValue={here / 100} required /></label>
    <label>Cobrado por {agency}<input name="there" type="number" min="0" step="0.01" defaultValue={there / 100} required /></label>
    <label>Quién cobra lo que falta<select name="pendingCollector" defaultValue={pendingWithAgency ? "AGENCY" : "HERE"}>
      <option value="HERE">Araucana</option><option value="AGENCY">{agency}</option>
    </select></label>
  </>;
}

export function MovementForm({ action, agency, bps, catalog, bookings, today }: {
  action: Action; agency: string; bps: number; catalog: CatalogItem[]; bookings: BookingOption[]; today: string;
}) {
  const [kind, setKind] = useState("AIRPORT_TRANSFER");
  const [bookingId, setBookingId] = useState("");
  const transfer = kind === "AIRPORT_TRANSFER";
  const availableBookings = bookings.filter(b => transfer ? b.bookingMode === "AIRPORT" : b.bookingMode !== "AIRPORT");
  const booking = transfer || kind === "OUR_SERVICE" ? availableBookings.find(b => b.id === bookingId) : undefined;
  const [quantity, setQuantity] = useState("1");
  const count = booking?.passengerCount ?? Number(quantity);
  return <AccountForm action={action} submit="Registrar movimiento">
    <label>Movimiento<select aria-label="Movimiento" name="kind" value={kind} onChange={e => { setKind(e.target.value); setBookingId(""); }}>
      <option value="AIRPORT_TRANSFER">Traslado al aeropuerto de Araucana · tarifa neta</option>
      <option value="OUR_SERVICE">Otro servicio de Araucana con comisión</option>
      <option value="AGENCY_SERVICE">{agency} presta el servicio</option>
    </select></label>
    <TemporalField label="Fecha" kind="date" name="date" defaultValue={today} required />
    {(transfer || kind === "OUR_SERVICE") && availableBookings.length > 0 && <label>Reserva derivada<select name="reservationId" value={bookingId} onChange={e => setBookingId(e.target.value)}>
      <option value="">Sin vincular a una reserva</option>
      {availableBookings.map(b => <option key={b.id} value={b.id}>{b.shortCode} · {transfer ? `${b.passengerCount} ${b.passengerCount === 1 ? "pasajero" : "pasajeros"}` : plata(b.totalCents, b.currency)}</option>)}
    </select></label>}
    {kind === "AGENCY_SERVICE" ? <label>Servicio de la agencia<select name="serviceId" required defaultValue="">
      <option value="">{catalog.length ? "Elegí un servicio" : "Primero agregá un servicio al catálogo"}</option>
      {catalog.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}
    </select></label> : transfer ? null : <label>Servicio de Araucana
      <input name="description" required maxLength={160} key={kind} placeholder="Ej. Salida guiada" /></label>}
    <label>Moneda<select name="currency" key={transfer ? "neto" : booking?.id ?? "manual"} defaultValue={transfer ? "ARS" : booking?.currency ?? "ARS"}>
      {(transfer ? ["ARS"] : booking ? [booking.currency] : currencies).map(c => <option key={c}>{c}</option>)}
    </select></label>
    {transfer ? <>
      <label>Pasajeros<input type="number" min="1" step="1" name="passengers" required readOnly={Boolean(booking)}
        value={booking?.passengerCount ?? quantity} onChange={e => setQuantity(e.target.value)} /></label>
      <label>Adicional total de la agencia<input type="number" min="0" step="0.01" name="extra" defaultValue="0" /></label>
      <p>Neto para Araucana · {plata(airportNetUnitCents)} por pasajero{count > 0 && ` · ${plata(count * airportNetUnitCents)} en total`}</p>
    </> : <label>Precio total del servicio
      <input name="total" key={booking?.id ?? "manual"} type="number" min="0.01" step="0.01" required
        readOnly={Boolean(booking)} defaultValue={booking ? booking.totalCents / 100 : undefined} /></label>}
    {!transfer && <CommissionInput bps={bps} />}
    <Collections key={kind} agency={agency} pendingWithAgency={transfer || kind === "AGENCY_SERVICE"} />
    {!transfer && <p className="muted">La comisión sobre el precio total le corresponde a {kind === "OUR_SERVICE" ? agency : "Araucana"} por derivar el servicio.</p>}
    <label>Referencia (opcional)<input name="reference" maxLength={140} placeholder="Pasajero, voucher o comprobante" /></label>
  </AccountForm>;
}

export function SettlementForm({ action, kind, balances, partial, provisional, today }: {
  action: Action; kind: "RECEIVED_FROM_AGENCY" | "PAID_TO_AGENCY"; balances: Record<string, number>;
  partial: boolean; provisional: boolean; today: string;
}) {
  const [currency, setCurrency] = useState("ARS");
  const [amount, setAmount] = useState("");
  const receipt = kind === "RECEIVED_FROM_AGENCY";
  const after = (balances[currency] ?? 0) + (receipt ? -1 : 1) * Math.round(Number(amount) * 100);
  const qualifier = currency === "ARS" && partial ? " parcial" : currency === "ARS" && provisional ? " provisorio" : "";
  return <AccountForm action={action} submit={receipt ? "Guardar cobro" : "Guardar pago"}>
    <input type="hidden" name="kind" value={kind} />
    <TemporalField label="Fecha" name="date" kind="date" defaultValue={today} required />
    <label>Moneda<select name="currency" value={currency} onChange={e => setCurrency(e.target.value)}>
      {currencies.map(unit => <option key={unit}>{unit}</option>)}
    </select></label>
    <label>Importe<input name="total" type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} required /></label>
    <label>Concepto<input name="description" maxLength={160} defaultValue={receipt ? "Cobro a la agencia" : "Pago a la agencia"} required /></label>
    <label className="span-2">Referencia (opcional)<input name="reference" maxLength={140} placeholder="Comprobante o liquidación" /></label>
    {Number(amount) > 0 && <p className="agencia-preview span-2" role="status">Saldo{qualifier} después del {receipt ? "cobro" : "pago"} · <strong>
      {after === 0 ? "Cuenta al día" : `${after > 0 ? "Nos deben" : "Les debemos"} ${plata(Math.abs(after), currency)} ${currency}`}
    </strong></p>}
  </AccountForm>;
}
