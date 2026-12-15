"use client";

import { CurrencyField } from "@/components/currency-field";
import { FormaDePagoCampo } from "@/components/forma-de-pago-campo";
import { AirportTransferChoice } from "../aeropuerto/reservar/private-checkout";
import type { AirportFares } from "@/lib/airport/fares";
import type { NaveOpcion } from "@/components/asignar-flota/selector-nave-chofer";
import { useSpecialAirport } from "./special-airport";
import { TemporalField } from "@/components/temporal/temporal-field";
import { startTransition, useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  billingModes, emptyLeg, localInput, localDateTime, MAX_TRIP_PAYMENTS, parseMoney, paymentKinds, statuses,
  tripPaymentTotals, type AssignmentInput, type PaymentInput, type Leg
} from "@/lib/special-trips/data";
import { matchClientByName, type ClientOption } from "@/lib/clients/referral-clients";
import styles from "./trip-form.module.css";
import { legRoute, pendingDeparture } from "@/lib/special-trips/itinerary";
import { TripItinerary } from "./trip-itinerary";
import { TripFleetModal } from "./trip-fleet-modal";
import { FleetConflictWarning } from "../fleet-assignment-form";
import { cancelTrip, saveTrip, type TripFormResult } from "./actions";
import { CancellationReasonField } from "./trip-cancellation";
import { ajustarOcupacion, cantidadDias, navesQueNoCubren, ocupacionDelViaje } from "@/lib/special-trips/rango";
import { horaDeMinutos } from "@/lib/special-trips/data";
import { distanciaDelViaje, kilometros, type DistanciaLocal, type DistanciaViaje } from "@/lib/special-trips/distancia";

type Option = { id: string; name: string; email?: string; internalNumber?: string | null; licensePlate?: string | null };
type Draft = {
  id: string | null; creationId?: string; version: string | null; serviceDate: string; endDate: string; startMinutes?: number | null; client: string; contact?: string | null;
  contactName?: string | null; contactPhone?: string | null;
  cancellationReason?: string | null;
  passengers?: number | null; status: string; notes?: string | null; legs: Leg[]; assignments: AssignmentInput[];
  billingMode: string; currency: string; total: string; payments: PaymentInput[];
  supplier?: string | null; invoice?: string | null; invoiceDate?: string; paymentStatus?: string | null;
};

function useDistancia(legs: Leg[]) {
  const [local, setLocal] = useState<DistanciaLocal | null>();
  const distancia = useMemo(() => distanciaDelViaje(legs, local), [legs, local]);
  useEffect(() => {
    if (distancia.tipo !== "calculando") return;
    void import("@/lib/special-trips/distancia-local").then(
      ({ distanciaLocal }) => setLocal(() => distanciaLocal),
      () => setLocal(null)
    );
  }, [distancia.tipo]);
  return distancia;
}

function Kilometraje({ distancia, recorridos }: { distancia: DistanciaViaje; recorridos: number }) {
  return <div className={styles.distancia} role="status" aria-label="Kilometraje del viaje" data-tipo={distancia.tipo}>
    {distancia.tipo === "pendiente" ? distancia.mensaje
      : distancia.tipo === "calculando" ? "Calculando distancia por ruta…"
      : distancia.tipo === "ruta" ? <>
        <span>Distancia estimada por ruta</span>
        <strong>{kilometros(distancia.metros)}</strong>
        {recorridos > 1 && <span>en {recorridos} recorridos</span>}
        <small>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>
          {" · "}<a href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM</a>
          {" · "}<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Corregir el mapa</a></small>
      </> : <>
        <span>Distancia en línea recta</span>
        <strong>{kilometros(distancia.metros)}</strong>
        <span>Sin trazado vial completo. Verificá la ruta antes de cotizar.</span>
        {distancia.mapa && <a href={distancia.mapa} target="_blank" rel="noreferrer">Ver en Google Maps</a>}
      </>}
  </div>;
}

export function TripForm({ draft, vehicles, drivers, clients = [], sugerencia, fares }: { fares?: AirportFares; sugerencia?: Pick<AssignmentInput, "vehicleId" | "driverId">; draft: Draft; vehicles: NaveOpcion[]; drivers: (Option & { email: string })[]; clients?: ClientOption[] }) {
  const [creationId] = useState(draft.creationId);
  const [legs, setLegs] = useState<Leg[]>(() => {
    const initial = draft.legs.length ? draft.legs : [emptyLeg];
    return draft.id ? initial : initial.map(leg => ({ ...leg, legKind: leg.legKind ?? "transfer" }));
  });
  const distancia = useDistancia(legs);
  const [fleet, setFleet] = useState(() => ({
    items: draft.assignments, range: ocupacionDelViaje(draft.serviceDate, draft.endDate)
  }));
  const [savingAssignments, setSavingAssignments] = useState(false);
  const [version, setVersion] = useState(draft.version);
  const [payments, setPayments] = useState(draft.payments);
  const [status, setStatus] = useState(draft.status);
  const tripToCancel = draft.status !== "CANCELLED" && status === "CANCELLED" ? draft.id : null;
  const [total, setTotal] = useState(draft.total);
  const [currency, setCurrency] = useState(draft.currency);
  const [billingMode, setBillingMode] = useState(draft.billingMode);
  const initialClient = matchClientByName(clients, draft.client);
  const [client, setClient] = useState(draft.client);
  const [contactName, setContactName] = useState(draft.contactName ?? initialClient?.contactName ?? "");
  const [contactPhone, setContactPhone] = useState(draft.contactPhone ?? initialClient?.phone ?? "");
  const selectedClient = matchClientByName(clients, client);

  function chooseClient(value: string) {
    setClient(value);
    const match = matchClientByName(clients, value);
    if (!match) return;
    if (!contactName.trim() && match.contactName) setContactName(match.contactName);
    if (!contactPhone.trim() && match.phone) setContactPhone(match.phone);
  }
  // Sale el / vuelve el: con la vuelta cargada el viaje figura en cada día y la nave queda ocupada el bloque.
  const [serviceDate, setServiceDate] = useState(draft.serviceDate);
  const [endDate, setEndDate] = useState(draft.endDate);
  const diaDe = (clave: string) => new Date(clave + "T00:00:00Z");
  const fechasValidas = /^\d{4}-\d{2}-\d{2}$/.test(serviceDate) && (!endDate || /^\d{4}-\d{2}-\d{2}$/.test(endDate));
  const dias = fechasValidas && endDate >= serviceDate ? cantidadDias({ serviceDate: diaDe(serviceDate), endDate: endDate ? diaDe(endDate) : null }) : 1;
  const bloque = ocupacionDelViaje(serviceDate, endDate);
  const assignments = ajustarOcupacion(fleet.items, fleet.range, bloque);
  const setAssignments = (items: AssignmentInput[]) => setFleet({ items, range: bloque });
  const sinCubrir = dias > 1 ? navesQueNoCubren(assignments, serviceDate, endDate) : [];
  const nombreNave = (id: string) => vehicles.find((v) => v.id === id)?.name ?? "La nave";
  const action = tripToCancel ? cancelTrip.bind(null, tripToCancel, version) : saveTrip.bind(null, draft.id, version);
  const [state, dispatch, pending] = useActionState(action, {} as TripFormResult);
  const cents = parseMoney(total);
  const { paid, balance } = tripPaymentTotals(cents, payments);
  const formatter = new Intl.NumberFormat("es-AR", { style: "currency", currency });
  const money = (value: number) => formatter.format(value / 100);
  const origin = legs[0]?.origin.trim();
  const last = legs.at(-1)!;
  const destination = (last.legKind === "outing" ? last.origin : last.destination).trim();
  const extremoLocal = (raw: string, zone: string) => {
    const instante = localDateTime(raw, zone);
    return instante ? localInput(instante) : "";
  };

  const localStart = extremoLocal(legs[0].departure, legs[0].zone);
  const rangoSugerido = sugerencia && {
    start: localStart,
    end: extremoLocal(last.arrival, last.arrivalZone ?? last.zone)
  };
  const initialTime = horaDeMinutos(draft.startMinutes);
  const [customStart, setCustomStart] = useState<string | null>(
    initialTime && initialTime !== localStart.slice(11) ? initialTime : null
  );
  const showDescriptions = Boolean(draft.id && draft.legs.some((leg) => leg.description && (!leg.origin || !leg.destination)));

  const airport = useSpecialAirport(fares, legs, serviceDate, setLegs, setServiceDate);

  function addPayment(kind: NonNullable<PaymentInput["kind"]>) {
    setPayments((items) => [...items, { date: localInput(new Date()).slice(0, 10), amount: "", note: "", kind }]);
  }

  return (
    <><form onSubmit={(event) => {
      event.preventDefault();
      if (savingAssignments || pending || airport.transfer) return;
      if (tripToCancel) {
        const reason = event.currentTarget.elements.namedItem("cancellationReason");
        if (!(reason instanceof HTMLTextAreaElement) || !reason.reportValidity()) return;
        const cancellation = new FormData();
        cancellation.set("cancellationReason", reason.value);
        startTransition(() => dispatch(cancellation));
        return;
      }
      const form = new FormData(event.currentTarget, event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : undefined);
      form.set("legs", JSON.stringify(legs));
      form.set("assignments", JSON.stringify(assignments));
      form.set("payments", JSON.stringify(payments));
      startTransition(() => dispatch(form));
    }}>
      {creationId && <input type="hidden" name="creationId" value={creationId} />}
      <fieldset disabled={pending} className={styles.form}>
        <TripItinerary schedule={airport.schedule} isNew={!draft.id} legs={legs} setLegs={airport.update} serviceDate={serviceDate} endDate={endDate}
          kilometraje={<Kilometraje distancia={distancia} recorridos={legs.length} />}
          setServiceDate={setServiceDate} setEndDate={setEndDate} currency={currency} showDescriptions={showDescriptions} />
        {!airport.transfer && <div className="checkout-layout">
          <div className="checkout-main">
            <section className={`plain-card admin-section ${styles.section}`}>
              <h2>Cliente y contacto</h2>
              <div className="admin-form-grid">
                <label className="span-2">Nombre de referencia (Cliente o grupo)
                  <input name="client" required maxLength={500} list="clientes-especiales" value={client}
                    onChange={(event) => chooseClient(event.target.value)} />
                  <datalist id="clientes-especiales">
                    {clients.map((option) => <option key={option.name} value={option.name}
                      label={[option.legalName, option.cuit].filter(Boolean).join(" · ") || option.name} />)}
                  </datalist>
                  <small className="muted" style={{ display: "block", marginTop: 4 }}>
                    Elegí un cliente con ficha fiscal o escribí un grupo nuevo.
                  </small>
                  {selectedClient ? <small className="muted" style={{ display: "block", marginTop: 2 }}>
                    Ficha: {selectedClient.legalName || selectedClient.name}{selectedClient.cuit ? ` · CUIT ${selectedClient.cuit}` : ""} ·{" "}
                    <Link className="table-link" href={`/admin/clientes?cliente=${encodeURIComponent(selectedClient.name)}`}>Ver datos fiscales</Link>
                  </small> : null}
                </label>
                {draft.contact ? <label>Contacto del registro original<input name="contact" maxLength={500} defaultValue={draft.contact} /></label> : null}
                <label>Referente del grupo<input name="contactName" maxLength={120} autoComplete="name" value={contactName}
                  onChange={(event) => setContactName(event.target.value)} /></label>
                <label>Teléfono de contacto<input name="contactPhone" type="tel" maxLength={32} autoComplete="tel" value={contactPhone}
                  onChange={(event) => setContactPhone(event.target.value)} /></label>
                <TemporalField label="Hora de inicio del recorrido" name="startTime" kind="time"
                  value={customStart ?? (legs[0].legKind ? localStart.slice(11) : initialTime)} onValueChange={setCustomStart}>
                  <small className="muted" style={{ display: "block", marginTop: 4 }}>
                    Es la hora del viaje, no la del turno de la nave. Va impresa en la orden de servicio.
                  </small>
                </TemporalField>
                <label>Pasajeros<input name="passengers" type="number" min="1" defaultValue={draft.passengers ?? ""} /></label>
                <label>Estado<select name="status" value={status} onChange={(e) => setStatus(e.target.value)}>{Object.entries(statuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
                {status === "CANCELLED" && <CancellationReasonField initialReason={draft.cancellationReason} />}
                <label className="span-2">Observaciones<textarea name="notes" maxLength={12000} defaultValue={draft.notes ?? ""} />
                  <small className="muted">Se muestran en el voucher del cliente.</small>
                </label>
              </div>
            </section>
            <section className={`plain-card admin-section ${styles.section}`}>
              <h2>Naves y choferes</h2>
              <p className="muted">Ingresá el intervalo durante el que la nave no estará disponible, en hora argentina.{dias > 1 ? ` Al agregar una, se propone el viaje entero (${dias} días).` : ""}</p>
              {assignments.some((item, i) => item !== fleet.items[i]) && <p role="status" className="muted">
                La ocupación de jornada completa se ajustó a las fechas del viaje. Revisá los horarios antes de guardar.
              </p>}
              {sinCubrir.length > 0 && <div className={styles.aviso} role="status">
                <p>{sinCubrir.map((a) => nombreNave(a.vehicleId)).join(", ")} no {sinCubrir.length === 1 ? "queda ocupada" : "quedan ocupadas"} todos los días del viaje: el tablero la{sinCubrir.length === 1 ? "" : "s"} va a mostrar libre{sinCubrir.length === 1 ? "" : "s"} mientras está afuera.</p>
                {!draft.id && <button type="button" className="ghost-button" onClick={() => setAssignments(assignments.map((a) => sinCubrir.includes(a) ? { ...a, ...bloque } : a))}>Ocupar los {dias} días</button>}
              </div>}
                <TripFleetModal id={draft.id} version={version} client={client} assignments={assignments}
                  vehicles={vehicles} drivers={drivers} sugerencia={sugerencia}
                  range={dias > 1 ? bloque : rangoSugerido ?? bloque} disabled={pending} onSavingChange={setSavingAssignments}
                  extend={sinCubrir.length ? { days: dias, assignments: assignments.map((a) => sinCubrir.includes(a) ? { ...a, ...bloque } : a) } : undefined}
                  onSaved={(next, savedVersion) => { if (savedVersion) setVersion(savedVersion); setAssignments(next); }} />
            </section>
            <section className={`plain-card admin-section ${styles.section}`} id="cobros">
              <h2>Precio y cobros</h2>
              <div className="admin-form-grid">
                <label>Importe acordado<input name="total" inputMode="decimal" placeholder="Ej. 450000" value={total} onChange={(e) => {
                  setTotal(e.target.value);
                  if (e.target.value && billingMode === "UNKNOWN") setBillingMode("FIXED");
                }} /></label>
                <CurrencyField label="Moneda" name="currency" value={currency} onValueChange={setCurrency} />
                <label className="span-2">Condición de cobro<select name="billingMode" value={billingMode} onChange={(e) => setBillingMode(e.target.value)}>{Object.entries(billingModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
              </div>
              {payments.map((payment, index) => {
                const change = (patch: Partial<PaymentInput>) => setPayments(payments.map((item, i) => i === index ? { ...item, ...patch } : item));
                return <fieldset className="admin-form-grid" key={payment.id ?? index}>
                  <legend>{payment.kind ? paymentKinds[payment.kind] : "Cobro"} {index + 1}</legend>
                  <TemporalField label="Fecha" kind="date" required={Boolean(payment.kind)} value={payment.date} onValueChange={next => change({ date: next })} />
                  <CurrencyField label="Moneda recibida" value={payment.currency ?? currency} onValueChange={next => {
                    if (next === "ARS" || next === "USD") change({ currency: next === currency ? undefined : next, appliedAmount: undefined });
                  }} />
                  <label>Importe recibido<input required inputMode="decimal" value={payment.amount} onChange={(e) => change({ amount: e.target.value })} /></label>
                  {payment.currency && payment.currency !== currency && <label>Equivalente aplicado ({currency})
                    <input required inputMode="decimal" value={payment.appliedAmount ?? ""} onChange={event => change({ appliedAmount: event.target.value })} />
                  </label>}
                  <FormaDePagoCampo value={payment.method ?? ""} onValueChange={method => change({ method })} />
                  <label className="span-2">Referencia del cobro<input maxLength={500} value={payment.note} onChange={(e) => change({ note: e.target.value })} /></label>
                  <button type="button" className="ghost-button" onClick={() => setPayments(payments.filter((_, i) => i !== index))}>Quitar cobro {index + 1}</button>
                </fieldset>;
              })}
              <div className={`inline-actions ${styles.paymentActions}`}>
                <button type="button" className="ghost-button" disabled={payments.length >= MAX_TRIP_PAYMENTS} onClick={() => addPayment("DEPOSIT")}>Cargar seña</button>
                <button type="button" className="ghost-button" disabled={payments.length >= MAX_TRIP_PAYMENTS} onClick={() => addPayment("PAYMENT")}>Agregar pago</button>
              </div>
              <details open={draft.supplier || draft.invoice || draft.invoiceDate || draft.paymentStatus ? true : undefined}>
                <summary>Datos de facturación</summary>
                <div className="admin-form-grid">
                  <label>Proveedor<input name="supplier" defaultValue={draft.supplier ?? ""} /></label>
                  <label>Factura<input name="invoice" defaultValue={draft.invoice ?? ""} /></label>
                  <TemporalField label="Fecha de factura" name="invoiceDate" kind="date" defaultValue={draft.invoiceDate} />
                  <label>Nota de pago<input name="paymentStatus" defaultValue={draft.paymentStatus ?? ""} /></label>
                </div>
              </details>
            </section>
          </div>
          <aside className="checkout-summary plain-card">
            <h2 className="route-title">Resumen del viaje</h2>
            <div className="summary-list" aria-live="polite">
              <div><span>Inicio</span><strong>{origin || "Por definir"}</strong></div>
              <div><span>Fin</span><strong>{destination || "Por definir"}</strong></div>
              {legs.length > 1 && legs.map((leg, index) => <div key={index}>
                <span>{leg.legKind === "outing" ? "Paseo" : leg.legKind === "return" ? "Vuelta" : `Tramo ${index + 1}`}</span>
                <strong>{legRoute(leg)}{leg.departureDate && <small className="muted"><br />{pendingDeparture(leg)}</small>}</strong>
              </div>)}
              <div><span>Duración</span><strong>{dias} {dias === 1 ? "día" : "días"}</strong></div>
              {distancia.tipo === "ruta" && <div><span>Distancia estimada por ruta</span><strong>{kilometros(distancia.metros)}</strong></div>}
              <div><span>Importe acordado</span><strong>{cents === null ? "Por confirmar" : money(cents)}</strong></div>
              <div><span>{payments.some(payment => payment.currency && payment.currency !== currency) ? "Aplicado al saldo" : "Cobrado"}</span><strong>{money(paid)}</strong></div>
              <div><span>{balance !== null && balance < 0 ? "Saldo a favor" : "Saldo pendiente"}</span><strong>{balance === null ? "Por determinar" : money(Math.abs(balance))}</strong></div>
            </div>
            {state.error && <p className="form-alert error" role="alert">{state.error}</p>}
            <FleetConflictWarning conflicts={state.conflicts} confirmation={state.confirmation} />
            {tripToCancel && <p>Al confirmar se guardan solo el estado y el motivo de cancelación.</p>}
            <button className="button" type="submit" disabled={savingAssignments} formNoValidate={Boolean(tripToCancel)}>{pending ? "Guardando…" : tripToCancel ? "Confirmar cancelación" : "Guardar viaje"}</button>
          </aside>
        </div>}
      </fieldset>
    </form>
    {airport.transfer && fares && airport.transfer.slug && <AirportTransferChoice fares={fares} vehicles={vehicles}
      drivers={drivers.map(driver => ({ ...driver, label: driver.name }))} slug={airport.transfer.slug}
      special={airport.transfer}>{null}</AirportTransferChoice>}
    </>
  );
}
