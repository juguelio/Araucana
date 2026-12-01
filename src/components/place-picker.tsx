"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AirportDraggableMap } from "./airport-draggable-map";
import { PlaceSearchInput } from "./place-search-input";
import { resolveMapPlace } from "@/lib/operations/route-map-places";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import styles from "./place-picker.module.css";

function readCoordinate(input: string, limit: number) {
  const decimal = input.trim().replace("−", "-").replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(decimal)) return null;
  const value = Number(decimal);
  return Math.abs(value) <= limit ? value : null;
}

function PointDialog({ label, initialName, initialPoint, maxLength, local, onSave, onClose }: {
  label: string; maxLength: number; local: boolean; initialName: string; initialPoint: PickupPoint | null;
  onSave: (name: string, point: PickupPoint | null) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [name, setName] = useState(initialName);
  const [latitude, setLatitude] = useState(initialPoint ? String(initialPoint[0]) : "");
  const [longitude, setLongitude] = useState(initialPoint ? String(initialPoint[1]) : "");
  const lat = readCoordinate(latitude, 90);
  const lng = readCoordinate(longitude, 180);
  const point: PickupPoint | null = lat !== null && lng !== null ? [lat, lng] : null;
  const reference = resolveMapPlace(name);
  const referencePoint = reference?.coords;

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  function mark([newLat, newLng]: PickupPoint) {
    setLatitude(String(newLat));
    setLongitude(String(newLng));
  }

  return createPortal(
    <dialog ref={dialog} className={styles.pointDialog} aria-labelledby={titleId} onCancel={onClose}>
      <h2 id={titleId}>Ubicación {label}</h2>
      <label>Nombre del lugar<input value={name} maxLength={maxLength} onChange={(e) => {
        setName(e.target.value);
        setLatitude("");
        setLongitude("");
      }} /></label>
      {referencePoint && <button type="button" className={styles.pointLink}
        onClick={() => mark(referencePoint)}>Usar referencia de {reference.name}</button>}
      <AirportDraggableMap point={point} approximate={false} disabled={false}
        initialView={referencePoint ? { center: referencePoint, zoom: 12 } : local ? undefined : { center: [-39.6, -70.8], zoom: 6 }}
        pointHint="Tocá el mapa o arrastrá el marcador para ajustar la ubicación."
        onSelect={mark} onMove={(location) => { mark(location); return true; }} />
      <details className={styles.coordinateFields}>
        <summary>Ingresar coordenadas</summary>
        <div><label>Latitud<input inputMode="decimal" value={latitude} placeholder="−40.1579" onChange={(e) => setLatitude(e.target.value)} /></label>
          <label>Longitud<input inputMode="decimal" value={longitude} placeholder="−71.3534" onChange={(e) => setLongitude(e.target.value)} /></label></div>
        {latitude.trim() && longitude.trim() && !point && <p className="field-error">La latitud debe estar entre −90 y 90, y la longitud entre −180 y 180.</p>}
      </details>
      {point && <p className="muted">Punto elegido · {point[0].toFixed(5)}, {point[1].toFixed(5)}</p>}
      <div className={styles.pointActions}>
        <button type="button" className="button" disabled={!name.trim() || !point} onClick={() => onSave(name.trim(), point)}>Confirmar ubicación</button>
        <button type="button" className="ghost-button" onClick={onClose}>Cancelar</button>
        {initialPoint && <button type="button" className={styles.pointLink} onClick={() => onSave(name.trim(), null)}>Quitar ubicación</button>}
      </div>
    </dialog>, document.body
  );
}

export function PlacePicker({ label, locationLabel, mapActionLabel, value, point, onChange, scope = "worldwide", className, placeholder, required, name, maxLength = 500 }: {
  label: string;
  locationLabel: string;
  mapActionLabel: string;
  value: string;
  point?: PickupPoint | null;
  onChange: (name: string, point: PickupPoint | null) => void;
  scope?: "worldwide" | "shared";
  className?: string;
  placeholder?: string;
  required?: boolean;
  name?: string;
  maxLength?: number;
}) {
  const [open, setOpen] = useState(false);
  return <div data-trip-place-control className={className ?? styles.placeControl}>
    <PlaceSearchInput label={label} value={value} hasPoint={Boolean(point)} onChange={onChange} scope={scope}
      required={required} name={name} maxLength={maxLength} placeholder={placeholder} />
    <button type="button" className={styles.pointLink} aria-label={point ? `Editar ubicación ${locationLabel}` : mapActionLabel}
      onClick={() => setOpen(true)}>{point ? "Editar ubicación" : "Ubicar en el mapa"}</button>
    {open && <PointDialog label={locationLabel} initialName={value} initialPoint={point ?? null} maxLength={maxLength} local={scope === "shared"}
      onClose={() => setOpen(false)} onSave={(name, point) => { onChange(name, point); setOpen(false); }} />}
  </div>;
}
