"use client";

import { useState, type FormEvent } from "react";
import { TemporalField } from "@/components/temporal/temporal-field";
import { MAX_STORED_PASSENGERS } from "@/lib/booking/passenger-fares";
import { argentina, timezones } from "@/lib/special-trips/data";

export function WidgetTripForm({ reference, disabled, submit }: {
  reference: string; disabled: boolean; submit: (data: unknown) => void;
}) {
  const [legs, setLegs] = useState([0]);
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const tramos = legs.map(id => Object.fromEntries(
      ["origen", "destino", "descripcion", "salida", "zona", "pais"].map(field => [field, data.get(`${field}-${id}`)])
    ));
    submit({ referencia: reference, pasajeros: Number(data.get("pasajeros")), tramos });
  }
  return <form onSubmit={create} aria-label="Alta del viaje">
    <h2>Crear la salida {reference}</h2>
    <fieldset disabled={disabled}>
      <legend>Recorrido y pasajeros</legend>
      {legs.map((id, index) => <fieldset key={id}>
        <legend>Tramo {index + 1}</legend>
        <label>Origen<input name={`origen-${id}`} maxLength={500} /></label>
        <label>Destino<input name={`destino-${id}`} maxLength={500} /></label>
        <label>Descripción del recorrido<textarea name={`descripcion-${id}`} maxLength={4000} /></label>
        <TemporalField kind="datetime-local" label={index === 0 ? "Fecha y hora de salida" : "Salida del tramo (opcional)"}
          required={index === 0} name={`salida-${id}`} />
        <label>Huso horario<select name={`zona-${id}`} defaultValue={argentina}>
          {timezones.map(zone => <option key={zone}>{zone}</option>)}
        </select></label>
        <label>País del recorrido<select name={`pais-${id}`} defaultValue="AR">
          <option value="AR">Argentina</option><option value="CL">Chile</option><option value="AR_CL">Argentina y Chile</option>
        </select></label>
        {index > 0 && <button type="button" className="ghost-button" onClick={() => setLegs(legs.filter(leg => leg !== id))}>Quitar tramo</button>}
      </fieldset>)}
      {legs.length < 200 && <button type="button" className="ghost-button" onClick={() => setLegs([...legs, legs[legs.length - 1] + 1])}>Agregar tramo</button>}
      <label>Total de pasajeros<input name="pasajeros" type="number" min={1} max={MAX_STORED_PASSENGERS} step={1} required /></label>
      <button className="button" type="submit">Confirmar viaje</button>
    </fieldset>
  </form>;
}
