"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { PrivateStopPlaceInput } from "../aeropuerto/reservar/private-places-editor";
import { PickupAddressFields } from "./[code]/pickup-address-form";
import { cambiosDeAlojamiento, iniciarAlojamiento, type EdicionAlojamiento } from "./edicion-alojamiento";
import { leerAlojamiento } from "./leer-alojamiento";

export function CambiarAlojamiento({ code, edit, setEdit, disabled, arrival }: {
  code: string; edit: EdicionAlojamiento | null; setEdit: Dispatch<SetStateAction<EdicionAlojamiento | null>>;
  disabled: boolean; arrival: boolean;
}) {
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [stopIndex, setStopIndex] = useState(0);
  const [mapOpen, setMapOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const loaded = edit !== null;
  useEffect(() => {
    if (loaded) return;
    let active = true;
    leerAlojamiento(code).then(data => {
      if (!active) return;
      if (data) setEdit(iniciarAlojamiento(data));
      else setError("No encontramos los datos del alojamiento de este traslado.");
    }).catch(() => { if (active) setError("No pudimos cargar el alojamiento."); });
    return () => { active = false; };
  }, [code, loaded, setEdit, attempt]);
  useEffect(() => {
    if (loaded) panel.current?.querySelector<HTMLElement>('select, [role="combobox"]')?.focus({ preventScroll: true });
  }, [loaded]);

  if (error) return <p role="alert">{error} <button type="button" className="table-link" onClick={() => {
    setError(""); setAttempt(n => n + 1);
  }}>Reintentar</button></p>;
  if (!edit) return <p role="status">Cargando el alojamiento…</p>;
  const { addressChanged, outside } = cambiosDeAlojamiento(edit);
  const stop = edit.kind === "private" ? edit.stops[stopIndex] : null;
  return <div className="reserva-alojamiento" ref={panel}>
    <h3 className="trip-search-panel-title">{arrival ? "Dónde se deja al pasajero" : "Dónde se busca al pasajero"}</h3>
    {edit.kind === "shared" ? <PickupAddressFields airport pickup={edit.pickup} coverage={edit.initial.coverage}
      changed={addressChanged} outside={outside} disabled={disabled} replacingLodging
      onChange={pickup => setEdit(old => old?.kind === "shared" ? { ...old, pickup } : old)}
      onLodgingName={name => setEdit(old => old?.kind === "shared" ? { ...old, name } : old)} />
      : stop && <>
        {edit.stops.length > 1 && <label>Parada del traslado
          <select value={stopIndex} onChange={event => { setStopIndex(Number(event.target.value)); setMapOpen(false); }}>
            {edit.stops.map((item, i) => <option key={i} value={i}>{i + 1}. {item.destination || edit.initial.stops[i].destination}</option>)}
          </select>
        </label>}
        <PrivateStopPlaceInput key={stopIndex} startSearch label="Hotel, cabaña o dirección" value={stop.destination} point={stop.point}
          disabled={disabled} mapOpen={mapOpen} showMap={() => setMapOpen(true)} onChange={(destination, point) => {
            setEdit(old => old?.kind === "private" ? { ...old, stops: old.stops.map((item, i) =>
              i === stopIndex ? { ...item, destination, point: point ?? null } : item) } : old);
          }} />
      </>}
  </div>;
}
