"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import { claveDeLugar } from "@/lib/booking/place-names";
import { routeStopPoint } from "@/lib/booking/route-stops";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { lugarDeTerminal } from "@/lib/booking/terminals";
import { resolveMapPlace } from "@/lib/operations/route-map-places";
import type { Locale } from "@/i18n/config";
import styles from "./place-picker.module.css";

const copy = {
  es: { open: "Ubicar en el mapa", search: "Buscar una parada", map: "Mapa de las paradas", pick: "Elegir parada", close: "Cancelar", empty: "No hay paradas con ese nombre.", hint: "Los marcadores indican la ubicación de referencia de cada parada.", from: "Parada de subida", to: "Parada de bajada", externalMap: "Buscar esta parada en Google Maps" },
  en: { open: "Locate on map", search: "Search for a stop", map: "Map of stops", pick: "Select stop", close: "Cancel", empty: "No stops match that name.", hint: "Markers show approximate locations.", from: "Boarding stop", to: "Drop-off stop", externalMap: "Find this stop on Google Maps" },
  pt: { open: "Localizar no mapa", search: "Buscar parada", map: "Mapa das paradas", pick: "Escolher parada", close: "Cancelar", empty: "Não há paradas com esse nome.", hint: "Os marcadores são referências de localidade.", from: "Parada de embarque", to: "Parada de desembarque", externalMap: "Buscar esta parada no Google Maps" }
};

type StopLink = (name: string) => { href: string; scroll?: boolean } | undefined;

export function RoutePlacePicker({ pointFor, linkFor, names, current, field, onChoose, locale = "es" }: {
  names: string[]; current: string; field: "desde" | "hacia"; onChoose: (name: string) => void; locale?: Locale; linkFor?: StopLink; pointFor?: (name: string) => PickupPoint | undefined;
}) {
  const [open, setOpen] = useState(false);
  const t = copy[locale];
  if (!names.length) return null;
  return <>
    <button className={styles.pointLink} type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>{t.open}</button>
    {open && <StopDialog pointFor={pointFor} linkFor={linkFor} names={names} current={current} label={field === "desde" ? t.from : t.to} t={t}
      onClose={() => setOpen(false)} onChoose={(name) => { setOpen(false); onChoose(name); }} />}
  </>;
}

function StopDialog({ pointFor, linkFor, names, current, label, t, onClose, onChoose }: {
  names: string[]; current: string; label: string; t: typeof copy.es; linkFor?: StopLink; pointFor?: (name: string) => PickupPoint | undefined; onClose: () => void; onChoose: (name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const title = useId();
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(current);
  const matches = useMemo(() => [...new Set(names)].filter(name => claveDeLugar(name).includes(claveDeLugar(query))), [names, query]);
  const pins = useMemo(() => matches.flatMap(name => {
    const coords = pointFor?.(name) ?? routeStopPoint(name) ?? resolveMapPlace(name)?.coords;
    return coords ? [{ name, coords }] : [];
  }), [matches, pointFor]);
  const selected = matches.includes(chosen) ? chosen : matches.length === 1 ? matches[0] : "";
  const link = selected ? linkFor?.(selected) : undefined;
  const stopWithoutPoint = Boolean(selected) && !pins.some(pin => pin.name === selected);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  useEffect(() => {
    if (!pins.length || failed) return;
    let cancelled = false;
    let map: LeafletMap | undefined;
    void import("leaflet").then(L => {
      if (cancelled || !canvas.current) return;
      // El diálogo puede cerrarse al elegir una parada mientras la rueda todavía está ampliando.
      map = L.map(canvas.current, { scrollWheelZoom: true, zoomAnimation: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19
      }).addTo(map);
      for (const pin of pins) {
        const text = document.createElement("span");
        text.textContent = pin.name;
        L.marker(pin.coords, { title: pin.name, alt: pin.name, icon: L.divIcon({ className: styles.stopPin, iconSize: [20, 20] }) })
          .bindTooltip(text).on("click", () => setChosen(pin.name)).addTo(map);
      }
      map.fitBounds(L.latLngBounds(pins.map(pin => pin.coords)), { padding: [24, 24], maxZoom: 12 });
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; map?.remove(); };
  }, [pins, failed]);

  return <dialog ref={dialog} className={styles.pointDialog} aria-labelledby={title} onCancel={onClose}
    onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}>
    <h2 id={title}>{label}</h2>
    <label>{t.search}<input type="search" autoComplete="off" onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} value={query} onChange={event => setQuery(event.target.value)} /></label>
    {pins.length > 0 && !failed && <>
      <div ref={canvas} className={styles.stopMap} role="region" aria-label={t.map} />
      <small>{t.hint}</small>
    </>}
    {stopWithoutPoint && <a className={styles.pointLink} target="_blank" rel="noreferrer"
      href={`https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: lugarDeTerminal(selected) })}`}>
      {t.externalMap} ↗
    </a>}
    <div className={styles.stopChoices} role="group" aria-label={label}>
      {matches.map(name => <button type="button" key={name} aria-pressed={selected === name}
        onClick={() => setChosen(name)}>{name}</button>)}
      {!matches.length && <p role="status">{t.empty}</p>}
    </div>
    <div className={styles.pointActions}>
      {link ? <Link className="button" href={link.href} scroll={link.scroll ?? false} onClick={onClose}>{t.pick}</Link>
        : <button className="button" type="button" disabled={!selected} onClick={() => onChoose(selected)}>{t.pick}</button>}
      <button className="ghost-button" type="button" onClick={onClose}>{t.close}</button>
    </div>
  </dialog>;
}
