"use client";

import { useState } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { ACCOUNTING_CATEGORY_LABELS, EXPENSE_CATEGORIES, EXPENSE_METHOD_LABELS, EXPENSE_METHODS } from "@/lib/accounting/types";
import { CurrencySelect } from "@/components/currency-select";
import { receiptAccept } from "@/lib/payments/receipt-validation";
import { shiftDateKey } from "@/lib/operations/day-board";
import type { OfflineSnapshot } from "@/lib/admin-offline/snapshot";
import { proofNumber, type OfflineCommand } from "@/lib/admin-offline/contracts";
import type { DeviceOperation } from "@/lib/admin-offline/device";
import { asAmount, asCurrency, CrewFields, Field, money, read, Submit, useSubmit, type Save } from "./formularios";

type EligibleBooking = { token: string; label: string; amount: number; currency: string; used: boolean };

function cashBookings(snapshot: OfflineSnapshot, queue: DeviceOperation[]) {
  const reservations: EligibleBooking[] = snapshot.reservations.map(row => ({
    token: row.id, label: `${row.code} · ${row.name}`, amount: row.amountCents, currency: row.currency,
    used: row.paymentStatus === "APPROVED"
  }));
  const specials: EligibleBooking[] = snapshot.cashTrips.map(row => ({
    token: row.id, label: row.client, amount: row.totalCents ?? 0, currency: row.currency, used: false
  }));
  for (const row of queue) {
    if (row.state === "resolved") continue;
    const op = row.operation;
    const command = op.command;
    if (command.kind === "airport") {
      command.legs.forEach((leg, index) => {
        const saved = row.result?.records?.[index];
        if (saved && reservations.some(item => item.token === saved.id)) return;
        reservations.push({ token: `local:${op.id}:${index}`, label: `${command.passenger.firstName} ${command.passenger.lastName} · ${proofNumber(op.id, index)}`,
          amount: leg.totalCents, currency: leg.currency, used: false });
      });
    }
    if (command.kind === "reservation" && !reservations.some(item => item.token === row.result?.records?.[0]?.id)) {
      reservations.push({ token: `local:${op.id}:0`, label: `${command.passenger.firstName} ${command.passenger.lastName} · ${proofNumber(op.id)}`,
        amount: command.totalCents, currency: command.currency, used: false });
    }
    if (command.kind === "special" && !specials.some(item => item.token === row.result?.records?.[0]?.id)) {
      specials.push({ token: `local:${op.id}:0`, label: command.client, amount: command.totalCents, currency: command.currency, used: false });
    }
  }
  return { reservations, specials };
}

function CashForm({ snapshot, operations, save }: { snapshot: OfflineSnapshot; operations: DeviceOperation[]; save: Save }) {
  const state = useSubmit(save);
  const [kind, setKind] = useState<"payment" | "special-payment" | "expense">("payment");
  const [selected, select] = useState("");
  const [receivedCurrency, setReceivedCurrency] = useState("");
  const { reservations, specials } = cashBookings(snapshot, operations);
  const choices = (kind === "special-payment" ? specials : reservations).filter(item => !item.used && (kind === "special-payment" || item.amount > 0));
  const item = choices.find(row => row.token === selected);
  const moneda = receivedCurrency || item?.currency || "ARS";
  const distinta = item && moneda !== item.currency;
  function build(data: FormData): OfflineCommand {
    const occurredOn = read(data, "date");
    const method = read(data, "method") as typeof EXPENSE_METHODS[number];
    if (kind === "expense") {
      return { kind, occurredOn, method, amountCents: asAmount(read(data, "amount")),
        category: read(data, "category") as typeof EXPENSE_CATEGORIES[number], vendor: read(data, "vendor"),
        vehicleId: read(data, "vehicleId") || undefined, notes: read(data, "notes") };
    }
    if (!item) throw new Error("Elegí una reserva o un viaje.");
    const [source, id, leg] = item.token.split(":");
    const currency = asCurrency(moneda);
    const expectedCurrency = asCurrency(item.currency);
    if (kind === "special-payment") return {
      kind, ...(source === "local" ? { tripOperationId: id } : { tripId: source }), amountCents: asAmount(read(data, "amount")),
      currency, expectedCurrency, appliedCents: distinta ? asAmount(read(data, "appliedAmount")) : undefined,
      occurredOn, method, paymentKind: read(data, "paymentKind") === "DEPOSIT" ? "DEPOSIT" : "PAYMENT"
    };
    return {
      kind, ...(source === "local" ? { reservationOperationId: id, leg: Number(leg) } : { reservationId: source, leg: 0 }),
      currency, expectedCurrency, expectedTotalCents: item.amount, occurredOn, method,
      amountCents: distinta ? asAmount(read(data, "amount")) : item.amount, reference: read(data, "reference")
    };
  }
  return <form className="local-card" onSubmit={event => void state.submit(event, build)}>
    <h2>Registrar movimiento</h2>
    <div className="local-grid">
      <Field label="Tipo"><select value={kind} onChange={event => { setKind(event.currentTarget.value as typeof kind); select(""); setReceivedCurrency(""); }}>
        <option value="payment">Cobro de reserva</option>
        <option value="special-payment">Cobro de viaje especial</option>
        <option value="expense">Egreso</option>
      </select></Field>
      <TemporalField kind="date" name="date" label="Fecha del movimiento" defaultValue={snapshot.today} required />
      <Field label="Medio de pago"><select name="method">{EXPENSE_METHODS.map(method => (
        <option key={method} value={method}>{EXPENSE_METHOD_LABELS[method]}</option>
      ))}</select></Field>
      {kind !== "expense" ? <>
        <Field label={kind === "special-payment" ? "Viaje especial" : "Reserva"}><select value={selected} required onChange={event => { select(event.currentTarget.value); setReceivedCurrency(""); }}>
          <option value="">Seleccioná</option>{choices.map(row => <option key={row.token} value={row.token}>{row.label}</option>)}
        </select></Field>
        {kind === "payment" && <Field label="Referencia"><input name="reference" maxLength={500} /></Field>}
        {kind === "special-payment" && <Field label="Concepto"><select name="paymentKind"><option value="PAYMENT">Pago</option><option value="DEPOSIT">Seña</option></select></Field>}
      </> : <>
        <Field label="Categoría"><select name="category">{EXPENSE_CATEGORIES.map(category => <option key={category} value={category}>{ACCOUNTING_CATEGORY_LABELS[category]}</option>)}</select></Field>
        <Field label="Proveedor"><input name="vendor" maxLength={120} /></Field>
        <Field label="Nave"><select name="vehicleId"><option value="">Sin nave asociada</option>{snapshot.vehicles.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
        <Field label="Detalle"><input name="notes" maxLength={500} /></Field>
      </>}
      {item && <Field label="Moneda recibida"><CurrencySelect value={moneda} onChange={event => setReceivedCurrency(event.target.value)} /></Field>}
      {(kind !== "payment" || distinta) && <Field label={item ? `Importe recibido (${moneda})` : "Importe"}><input name="amount" inputMode="decimal" required /></Field>}
      {kind === "special-payment" && distinta && <Field label={`Equivalente aplicado (${item.currency})`}>
        <input name="appliedAmount" inputMode="decimal" required />
      </Field>}
      <Field label="Comprobante"><input name="attachment" type="file" accept={receiptAccept} /></Field>
    </div>
    {item && kind === "payment" && <p>Total acordado <strong>{money(item.amount, item.currency)}</strong></p>}
    <Submit state={state}>Guardar movimiento</Submit>
  </form>;
}

export function CashPanel({ snapshot, operations, save }: { snapshot: OfflineSnapshot; operations: DeviceOperation[]; save: Save }) {
  const [day, setDay] = useState(snapshot.today);
  const movements = snapshot.cash.filter(item => item.day === day);
  const pending = operations.filter(row => (row.state === "pending" || row.state === "review") &&
    "occurredOn" in row.operation.command && row.operation.command.occurredOn === day);
  const currencies = [...new Set(movements.map(item => item.currency))];
  return <>
    <section className="local-card">
      <h2>Arqueo</h2>
      <TemporalField kind="date" label="Día de Caja" value={day} max={snapshot.today} min={shiftDateKey(snapshot.today, -7)} onValueChange={setDay} />
      <p><strong>Última copia sincronizada</strong></p>
      {currencies.map(currency => {
        const filtered = movements.filter(item => item.currency === currency);
        const income = filtered.filter(item => item.kind === "payment").reduce((total, item) => total + item.amountCents, 0);
        const expenses = filtered.filter(item => item.kind === "expense").reduce((total, item) => total + item.amountCents, 0);
        return <p key={currency}>{currency} · Cobros {money(income, currency)} · Egresos {money(expenses, currency)} · Saldo <strong>{money(income - expenses, currency)}</strong></p>;
      })}
      {!currencies.length && <p>La copia de ese día no tiene movimientos.</p>}
      {movements.length > 0 && <details className="local-record"><summary>Ver movimientos sincronizados</summary>
        <ul>{movements.map((item, index) => <li key={`${item.id}-${index}`}>
          {item.kind === "expense" ? "Egreso" : "Cobro"} · {item.label} · {money(item.amountCents, item.currency)}
          {item.method && ` · ${EXPENSE_METHOD_LABELS[item.method as keyof typeof EXPENSE_METHOD_LABELS] ?? item.method}`}
        </li>)}</ul>
      </details>}
      <p><strong>Movimientos pendientes de este equipo</strong></p>
      {pending.map(row => {
        const command = row.operation.command;
        if (!("occurredOn" in command)) return null;
        return <p key={row.operation.id}>{command.kind === "expense" ? "Egreso" : "Cobro"} · {money(command.amountCents,
          command.kind === "expense" ? "ARS" : command.currency)} · {row.state === "review" ? "Revisar" : "Por sincronizar"}</p>;
      })}
      {!pending.length && <p>Este equipo no tiene movimientos pendientes para ese día.</p>}
    </section>
    <CashForm snapshot={snapshot} operations={operations} save={save} />
  </>;
}

type Row = OfflineSnapshot["board"][number]["rows"][number];

function EditCrew({ snapshot, row, unit, save }: { snapshot: OfflineSnapshot; row: Row; unit: Row["units"][number]; save: Save }) {
  const state = useSubmit(save);
  if (!snapshot.actor.admin && (unit.target === "regular" || unit.target === "regular-unit")) {
    return <p>{unit.vehicleName} · {unit.driverName ?? "Sin chofer"}</p>;
  }
  return <details className="local-record">
    <summary>{unit.vehicleName || "Sin nave"} · {unit.driverName ?? "Sin chofer"}</summary>
    <form aria-label={`Cambiar nave o chofer de ${row.title}`} onSubmit={event => void state.submit(event, data => ({
      kind: "crew", target: unit.target, targetId: unit.id, version: unit.version,
      vehicleId: read(data, "vehicleId"), driverId: read(data, "driverId") || null
    }))}>
      <CrewFields snapshot={snapshot} initialVehicle={unit.vehicleId} initialDriver={unit.driverId} />
      <Submit state={state}>Guardar asignación</Submit>
    </form>
  </details>;
}

function passengersOfDeparture(snapshot: OfflineSnapshot, row: Row, day: string, operations: DeviceOperation[]) {
  const schedules = new Set([row.serviceId, ...row.units.filter(unit => unit.target === "regular").map(unit => unit.id)]);
  const found = snapshot.reservations.filter(reservation => reservation.day === day && (
    (row.area === "AEROPUERTO" && reservation.airport?.flightId === row.serviceId) ||
    (row.area === "RUTA" && reservation.scheduleId && schedules.has(reservation.scheduleId)) ||
    (row.area === "CHAPELCO" && reservation.bookingMode === "CHAPELCO")
  ));
  const savedIds = new Set(found.map(item => item.id));
  const local = operations.flatMap(({ operation, result, state }) => {
    if (state === "resolved") return [];
    const command = operation.command;
    const slots = command.kind === "reservation" && row.area === "RUTA" && schedules.has(command.scheduleId) ? [0] :
      command.kind === "airport" && row.area === "AEROPUERTO" ? command.legs.flatMap((leg, index) => leg.flightId === row.serviceId ? [index] : []) : [];
    if (command.kind !== "reservation" && command.kind !== "airport") return [];
    return slots.filter(index => !savedIds.has(result?.records?.[index]?.id ?? "")).map(index => ({
      id: `${operation.id}:${index}`, name: `${command.passenger.firstName} ${command.passenger.lastName}`,
      code: result?.records?.[index]?.shortCode ?? proofNumber(operation.id, slots.length > 1 ? index : undefined),
      size: command.passengerCount
    }));
  });
  return { found, local };
}

export function DeparturesPanel({ snapshot, operations, save }: { snapshot: OfflineSnapshot; operations: DeviceOperation[]; save: Save }) {
  const [day, setDay] = useState(snapshot.today);
  const rows = snapshot.board.find(item => item.day === day)?.rows ?? [];
  return <section className="local-card">
    <h2>Salidas del día</h2>
    <TemporalField kind="date" label="Día de las salidas" value={day} min={snapshot.today} max={snapshot.readyThrough} onValueChange={setDay} />
    <div className="local-list">
      {rows.map(row => {
        const { found, local } = passengersOfDeparture(snapshot, row, day, operations);
        const passengerCount = row.passengers + local.reduce((count, item) => count + item.size, 0);
        return <details key={row.key} className="local-record">
        <summary>{row.time} · {row.title} · {passengerCount} pax{row.capacity != null && ` · ${row.capacity} plazas`}</summary>
        {row.units.map(unit => {
          const pending = [...operations].reverse().find(item =>
            item.operation.command.kind === "crew" && item.operation.command.targetId === unit.id &&
            (item.state === "pending" || item.state === "review"));
          const next = pending?.operation.command;
          return <div key={`${unit.id}-${unit.version}`}>
            {next?.kind === "crew" && <p><strong>{pending?.state === "review" ? "En revisión" : "Guardado en este equipo"}</strong> · {
              snapshot.vehicles.find(item => item.id === next.vehicleId)?.name ?? "Nave"
            } · {snapshot.drivers.find(item => item.id === next.driverId)?.name ?? "Sin chofer"}</p>}
            <EditCrew snapshot={snapshot} row={row} unit={unit} save={save} />
          </div>;
        })}
        {!row.units.length && <p>La copia no tiene naves asignadas a este servicio.</p>}
        {(found.length > 0 || local.length > 0) && <ul aria-label="Pasajeros de la salida">
          {found.map(item => <li key={item.id}>{item.name} · {item.size} pax · {item.code}</li>)}
          {local.map(item => <li key={item.id}>{item.name} · {item.size} pax · {item.code} · Cargado en este equipo</li>)}
        </ul>}
      </details>;
      })}
      {!rows.length && <p>La copia de ese día no tiene salidas.</p>}
    </div>
  </section>;
}
