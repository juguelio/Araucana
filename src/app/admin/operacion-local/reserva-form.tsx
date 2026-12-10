"use client";

import { useState } from "react";
import { localDateKey } from "@/lib/operations/day-board";
import { corridorStops, segmentPrice } from "@/lib/booking/segment-fares";
import { fareCounts, reservationTotalCents } from "@/lib/booking/passenger-fares";
import type { OfflineSnapshot } from "@/lib/admin-offline/snapshot";
import type { OfflineCommand } from "@/lib/admin-offline/contracts";
import { asAmount, asCurrency, BookingDay, FareFields, Field, money, passengerIdentity, PassengerFields,
  read, readFares, readPassenger, Submit, time, useSubmit, type OnSaved, type Save } from "./formularios";

export function ReservationForm({ snapshot, save, onSaved }: { snapshot: OfflineSnapshot; save: Save; onSaved: OnSaved }) {
  const [day, setDay] = useState(snapshot.today);
  const [selected, select] = useState("");
  const [count, setCount] = useState(1);
  const schedules = snapshot.schedules.filter(schedule => localDateKey(new Date(schedule.departureAt)) === day &&
    Date.parse(schedule.departureAt) > Date.now());
  const schedule = schedules.find(item => item.id === selected);
  const stops = schedule ? corridorStops(schedule.route) : [];
  const state = useSubmit(save, onSaved);
  function build(data: FormData): OfflineCommand {
    if (!schedule) throw new Error("Elegí una salida.");
    const fares = readFares(data);
    const boardingStop = read(data, "boarding") || undefined;
    const dropoffStop = read(data, "dropoff") || undefined;
    const amount = segmentPrice(schedule.route, boardingStop, dropoffStop);
    if (amount === undefined) throw new Error("Las paradas elegidas no tienen tarifa. Revisá origen y destino.");
    const total = read(data, "total");
    return {
      kind: "reservation", passenger: readPassenger(data), ...fares, scheduleId: schedule.id, boardingStop, dropoffStop,
      currency: asCurrency(schedule.route.currency), totalCents: total ? asAmount(total) :
        reservationTotalCents(amount, fareCounts(fares.passengerCount, fares.halfFareCount, fares.freeFareCount)),
      additionalPassengers: Array.from({ length: count - 1 }, (_, index) => passengerIdentity(data, `p${index + 2}-`))
    };
  }
  return <form className="local-card" onSubmit={event => void state.submit(event, build)}>
    <h2>Confirmar reserva de Servicio Público</h2>
    <div className="local-grid">
      <BookingDay snapshot={snapshot} day={day} setDay={value => { setDay(value); select(""); }} />
      <Field label="Salida"><select required value={selected} onChange={event => select(event.currentTarget.value)}>
        <option value="">Elegí una salida</option>
        {schedules.map(item => <option key={item.id} value={item.id}>{time(item.departureAt)} · {item.route.from} → {item.route.to}</option>)}
      </select></Field>
    </div>
    {schedule && <div className="local-grid" key={schedule.id}>
      <Field label="Subida"><select name="boarding"><option value="">{schedule.route.from}</option>{stops.map(stop => <option key={stop}>{stop}</option>)}</select></Field>
      <Field label="Bajada"><select name="dropoff"><option value="">{schedule.route.to}</option>{stops.map(stop => <option key={stop}>{stop}</option>)}</select></Field>
      <Field label={`Precio final (tarifa base ${money(schedule.route.priceCents, schedule.route.currency)} por pasajero)`}>
        <input name="total" inputMode="decimal" placeholder="Usar el tarifario guardado" />
      </Field>
    </div>}
    <FareFields count={count} onCount={value => setCount(Math.min(250, Math.max(1, value)))} />
    <fieldset><legend>Pasajero titular</legend><PassengerFields /></fieldset>
    {Array.from({ length: count - 1 }, (_, index) => <fieldset key={index}>
      <legend>Pasajero {index + 2}</legend><PassengerFields contact={false} prefix={`p${index + 2}-`} />
    </fieldset>)}
    <Submit state={state}>Confirmar y guardar en este equipo</Submit>
  </form>;
}
