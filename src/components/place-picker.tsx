"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AirportDraggableMap } from "./airport-draggable-map";
import { PlaceSearchInput, type PlaceSearchOption } from "./place-search-input";
import { resolveMapPlace } from "@/lib/operations/route-map-places";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import styles from "./place-picker.module.css";

function readCoordinate(input: string, limit: number) {
  const decimal = input.trim().replace("−", "-").replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(decimal)) return null;
  const value = Number(decimal);
  return Math.abs(value) <= limit ? value : null;
}

type MapFieldsProps = {
  name: string; latitude: string; longitude: string; point: PickupPoint | null; focusZoom?: number;
  scope: "worldwide" | "shared" | "private";
  mark: (location: PickupPoint, zoom?: number) => void;
  setLatitude: (value: string) => void; setLongitude: (value: string) => void;
};

function MapFields({ name, latitude, longitude, point, focusZoom, scope, mark, setLatitude, setLongitude }: MapFieldsProps) {
  const reference = resolveMapPlace(name);
  const referencePoint = reference?.coords;
  return <>
    {referencePoint && <button type="button" className={styles.pointLink}
      onClick={() => mark(referencePoint, 15)}>Usar referencia de {reference.name}</button>}
    <AirportDraggableMap point={point} focusZoom={focusZoom} approximate={false} disabled={false}
      initialView={referencePoint ? { center: referencePoint, zoom: 12 } : scope === "worldwide" ? { center: [-39.6, -70.8], zoom: 6 } : undefined}
      pointHint="Tocá el mapa o arrastrá el marcador para ajustar la ubicación."
      onSelect={mark} onMove={(location) => { mark(location); return true; }} />
    <details className={styles.coordinateFields}>
      <summary>Ingresar coordenadas</summary>
      <div><label>Latitud<input inputMode="decimal" value={latitude} placeholder="−40.1579" onChange={e => setLatitude(e.target.value)} /></label>
        <label>Longitud<input inputMode="decimal" value={longitude} placeholder="−71.3534" onChange={e => setLongitude(e.target.value)} /></label></div>
      {latitude.trim() && longitude.trim() && !point && <p className="field-error">La latitud debe estar entre −90 y 90, y la longitud entre −180 y 180.</p>}
    </details>
    {point && <p className="muted">Punto elegido · {point[0].toFixed(5)}, {point[1].toFixed(5)}</p>}
  </>;
}

function PointDialog({ label, initialName, initialPoint, maxLength, scope, onSave, onClose }: {
  label: string; maxLength: number; scope: MapFieldsProps["scope"]; initialName: string; initialPoint: PickupPoint | null;
  onSave: (name: string, point: PickupPoint | null) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [name, setName] = useState(initialName);
  const [latitude, setLatitude] = useState(initialPoint ? String(initialPoint[0]) : "");
  const [longitude, setLongitude] = useState(initialPoint ? String(initialPoint[1]) : "");
  const [focusZoom, setFocusZoom] = useState<number>();
  const lat = readCoordinate(latitude, 90);
  const lng = readCoordinate(longitude, 180);
  const point = useMemo<PickupPoint | null>(() => lat !== null && lng !== null ? [lat, lng] : null, [lat, lng]);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  function mark(location: PickupPoint | null, zoom?: number) {
    setLatitude(location ? String(location[0]) : "");
    setLongitude(location ? String(location[1]) : "");
    setFocusZoom(zoom);
  }

  return createPortal(
    <dialog ref={dialog} className={styles.pointDialog} aria-labelledby={titleId} onCancel={onClose}>
      <h2 id={titleId}>Ubicación {label}</h2>
      <div className={styles.dialogSearch}>
        <PlaceSearchInput inline label="Buscar lugar o dirección" value={name} hasPoint={Boolean(point)} scope={scope} maxLength={maxLength}
          onChange={(value, location, approximate) => {
            setName(value);
            mark(location, location ? (approximate ? 15 : 18) : undefined);
          }} />
      </div>
      <MapFields name={name} latitude={latitude} longitude={longitude} point={point} focusZoom={focusZoom} scope={scope} mark={mark}
        setLatitude={next => { setLatitude(next); setFocusZoom(undefined); }}
        setLongitude={next => { setLongitude(next); setFocusZoom(undefined); }} />
      <div className={styles.pointActions}>
        <button type="button" className="button" disabled={!name.trim() || !point} onClick={() => onSave(name.trim(), point)}>Confirmar ubicación</button>
        <button type="button" className="ghost-button" onClick={onClose}>Cancelar</button>
        {initialPoint && <button type="button" className={styles.pointLink} onClick={() => onSave(name.trim(), null)}>Quitar ubicación</button>}
      </div>
    </dialog>, document.body
  );
}

type PlacePickerProps = {
  label: string;
  locationLabel: string;
  mapActionLabel: string;
  value: string;
  point?: PickupPoint | null;
  onChange: (name: string, point: PickupPoint | null) => void;
  scope?: MapFieldsProps["scope"];
  className?: string;
  placeholder?: string;
  required?: boolean;
  name?: string;
  maxLength?: number;
};

export function PlacePicker({ label, locationLabel, mapActionLabel, value, point, onChange, scope = "worldwide", className, placeholder, required, name, maxLength = 500 }: PlacePickerProps) {
  const [open, setOpen] = useState(false);
  return <div data-trip-place-control className={className ?? styles.placeControl}>
    <PlaceSearchInput label={label} value={value} hasPoint={Boolean(point)} onChange={onChange} scope={scope}
      required={required} name={name} maxLength={maxLength} placeholder={placeholder} />
    <button type="button" className={styles.pointLink} aria-label={point ? `Editar ubicación ${locationLabel}` : mapActionLabel}
      onClick={() => setOpen(true)}>{point ? "Editar ubicación" : "Ubicar en el mapa"}</button>
    {open && <PointDialog label={locationLabel} initialName={value} initialPoint={point ?? null} maxLength={maxLength} scope={scope}
      onClose={() => setOpen(false)} onSave={(name, point) => { onChange(name, point); setOpen(false); }} />}
  </div>;
}

/** El itinerario despliega un solo mapa debajo de los campos del recorrido. */
export function InlinePlacePicker({ airportLabel, label, locationLabel, mapActionLabel, value, point, onChange, open, onOpenChange, onConfirm, onCancel, routeOptions,
  className, placeholder, required, maxLength = 500, scope = "worldwide" }: Omit<PlacePickerProps, "name"> & {
  routeOptions?: PlaceSearchOption[];
  airportLabel?: string;
  open: boolean; onOpenChange: (open: boolean) => void;
  onConfirm?: (name: string, point?: PickupPoint | null) => void;
  onCancel?: PlacePickerProps["onChange"];
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const original = useRef({ value, point });
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [zoom, setZoom] = useState<number>();

  function show() {
    if (open) return;
    original.current = { value, point };
    setLatitude(point ? String(point[0]) : "");
    setLongitude(point ? String(point[1]) : "");
    setZoom(undefined);
    onOpenChange(true);
  }
  function close() {
    onOpenChange(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function update(text: string, coords: PickupPoint | null, approximate?: boolean) {
    setLatitude(coords ? String(coords[0]) : "");
    setLongitude(coords ? String(coords[1]) : "");
    setZoom(coords ? (approximate ? 15 : 18) : undefined);
    onChange(text, coords);
  }
  function nameForPoint(coords: PickupPoint) {
    return !value.trim() || /^Punto en el mapa \(.*\)$/.test(value)
      ? `Punto en el mapa (${coords.map(n => n.toFixed(5)).join(", ")})` : value;
  }

  function updateCoordinates(latText: string, lngText: string) {
    const lat = readCoordinate(latText, 90);
    const lng = readCoordinate(lngText, 180);
    setLatitude(latText);
    setLongitude(lngText);
    setZoom(undefined);
    const coords: PickupPoint | null = lat !== null && lng !== null ? [lat, lng] : null;
    onChange(coords ? nameForPoint(coords) : value, coords);
  }
  return <>
    <div data-trip-place-control className={className ?? styles.placeControl}
      onFocusCapture={event => { if (event.target instanceof HTMLInputElement) show(); }}
      onBlurCapture={event => {
        if (event.target instanceof HTMLInputElement && !document.getElementById(id)?.contains(event.relatedTarget)) onConfirm?.(value, point);
      }}>
      <PlaceSearchInput airportLabel={airportLabel} label={label} value={value} hasPoint={Boolean(point)} routeOptions={routeOptions} scope={scope}
        onSelect={option => {
          const name = option.label.slice(0, maxLength);
          update(name, option.point, option.approximate);
          onConfirm?.(name, option.point);
        }} onChange={update} required={required} placeholder={placeholder} maxLength={maxLength} />
      <button ref={trigger} type="button" className={styles.pointLink} aria-expanded={open}
        aria-controls={open ? id : undefined} aria-label={open ? `Ocultar mapa ${locationLabel}` : point ? `Editar ubicación ${locationLabel}` : mapActionLabel}
        onClick={() => { if (open) close();
          else trigger.current?.parentElement?.querySelector("input")?.focus({ preventScroll: true }); }}>{open ? "Ocultar mapa" : point ? "Editar ubicación" : "Ubicar en el mapa"}</button>
    </div>
    {open && <section id={id} className={styles.inlineMap} aria-label={`Ubicación ${locationLabel}`}>
      <h3>Ubicación {locationLabel}</h3>
      <MapFields name={value} latitude={latitude} longitude={longitude} point={point ?? null} focusZoom={zoom} scope={scope}
        mark={(coords, level) => update(nameForPoint(coords), coords, level === 15)}
        setLatitude={next => updateCoordinates(next, longitude)} setLongitude={next => updateCoordinates(latitude, next)} />
      <div className={styles.pointActions}>
        <button type="button" className="button" disabled={Boolean((latitude || longitude) && !point)} onClick={() => { close(); onConfirm?.(value, point); }}>Listo</button>
        <button type="button" className="ghost-button" onClick={() => {
          (onCancel ?? onChange)(original.current.value, original.current.point ?? null); close();
        }}>Cancelar</button>
        {point && <button type="button" className={styles.pointLink} onClick={() => update(value, null)}>Quitar ubicación</button>}
      </div>
    </section>}
  </>;
}
