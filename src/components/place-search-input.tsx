import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { IconoAvion, IconoPin } from "./route-place-icons";
import { createPortal } from "react-dom";
import { lodgingNameWords, suggestMunicipalLodgings } from "@/lib/airport/lodging-catalogue";
import { fetchPlaceSuggestions } from "@/lib/airport/client-place-suggestions";
import type { AirportPlaceSuggestion } from "@/lib/airport/place-suggestions";
import { distanceMeters } from "@/lib/driver/location";
import { suggestRouteMapPlaces } from "@/lib/operations/route-map-places";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import styles from "./place-picker.module.css";

type Props = {
  airportLabel?: string;
  routeOptions?: PlaceSearchOption[];
  label: string;
  value: string;
  hasPoint: boolean;
  inline?: boolean;
  required?: boolean;
  disabled?: boolean;
  name?: string;
  scope?: "worldwide" | "shared" | "private";
  maxLength?: number;
  placeholder?: string;
  onSelect?: (option: PlaceSearchOption) => void;
  onChange: (name: string, point: PickupPoint | null, approximate?: boolean) => void;
};

export type PlaceSearchOption = { label: string; point: PickupPoint | null; source: AirportPlaceSuggestion["source"] | "reference" | "route"; detail?: string; activate?: () => void; approximate: boolean; lodgingId?: string };
type Remote = { query: string; options: PlaceSearchOption[]; failed?: boolean };

function sameSuggestion(existing: PlaceSearchOption, incoming: PlaceSearchOption) {
  if (existing.lodgingId && incoming.lodgingId) return existing.lodgingId === incoming.lodgingId;
  if (existing.label === incoming.label && existing.point?.[0] === incoming.point?.[0] && existing.point?.[1] === incoming.point?.[1]) return true;
  if (!existing.lodgingId || !existing.point || !incoming.point) return false;
  const name = lodgingNameWords(existing.label.split(",")[0]).join(" ");
  if (!name || name !== lodgingNameWords(incoming.label.split(",")[0]).join(" ")) return false;
  // El geocodificador puede marcar otra entrada del mismo hotel. Un homónimo lejano sigue siendo una opción.
  return distanceMeters(
    { latitude: existing.point[0], longitude: existing.point[1] },
    { latitude: incoming.point[0], longitude: incoming.point[1] }
  ) <= 50;
}

export function PlaceSearchInput({ airportLabel, label, value, hasPoint, inline = false, required, disabled, placeholder, name, scope = "worldwide", maxLength = 500, onChange, onSelect, routeOptions }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [editing, setEditing] = useState(inline);
  const [remote, setRemote] = useState<Remote | null>(null);
  const [active, setActive] = useState(-1);
  const term = editing ? value.trim() : "";
  const searching = term.length >= 3 && (inline || term.length <= 160);
  const result = remote?.query === term ? remote : null;
  const references: PlaceSearchOption[] = searching && scope !== "shared" ? suggestRouteMapPlaces(term).slice(0, 4).map((place) => ({
    label: place.name, point: place.coords, source: "reference", approximate: true
  })) : [];
  const options = editing && routeOptions ? [...routeOptions] : [];
  for (const reference of references) {
    if (!options.some(existing => sameSuggestion(existing, reference))) options.push(reference);
  }
  if (searching && scope !== "shared") options.push(...suggestMunicipalLodgings(term));
  for (const option of result?.options ?? []) {
    if (!options.some(existing => sameSuggestion(existing, option))) options.push(option);
  }
  // Las sugerencias locales también aparecen antes de recibir la búsqueda remota.
  const [points, setPoints] = useState<Record<string, PickupPoint> | null>(null);
  const needsPoints = options.some(option => option.lodgingId);
  useEffect(() => {
    if (!needsPoints) { setPoints(null); return; }
    const controller = new AbortController();
    fetch("/api/v1/airport/address", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]) })
      .then(response => response.ok ? response.json() : {})
      .then(data => { if (!controller.signal.aborted) setPoints(data); })
      .catch(() => { if (!controller.signal.aborted) setPoints({}); });
    return () => controller.abort();
  }, [needsPoints]);
  for (let index = options.length - 1; index >= 0; index--) {
    const option = options[index];
    if (option.lodgingId && !points) {
      options.splice(index, 1);
      continue;
    }
    const point = option.lodgingId && points?.[option.lodgingId];
    if (point) options[index] = { ...option, point, approximate: false, detail: "Entrada marcada por La Araucana" };
  }
  const hasOptions = editing && options.length > 0;
  const showPopup = searching || hasOptions;

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const matches = await fetchPlaceSuggestions(term.slice(0, 160).trimEnd(), scope, controller.signal);
        if (!controller.signal.aborted) setRemote({ query: term, options: matches.filter(m => m.point || m.lodgingId) });
      } catch {
        if (!controller.signal.aborted) setRemote({ query: term, options: [], failed: true });
      }
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [scope, searching, term]);

  // El formulario tiene varias grillas y paneles. Anclar la lista al campo en el viewport evita que la recorten.
  useLayoutEffect(() => {
    if (!showPopup || inline) return;
    function position() {
      if (!input.current || !popup.current) return;
      // Mantener a la vista tanto el buscador como su acción «Ubicar en el mapa».
      const control = input.current.closest("[data-trip-place-control]") ?? input.current;
      const { left, width, top, bottom } = control.getBoundingClientRect();
      const viewport = window.visualViewport;
      const x = viewport?.offsetLeft ?? 0;
      const y = viewport?.offsetTop ?? 0;
      const availableWidth = viewport?.width ?? window.innerWidth;
      const below = y + (viewport?.height ?? window.innerHeight) - bottom - 8;
      const above = top - y - 8;
      const opensAbove = below < 200 && above > below;
      const popupWidth = Math.min(Math.max(width, 300), availableWidth - 16);
      Object.assign(popup.current.style, {
        left: `${Math.max(x + 8, Math.min(left, x + availableWidth - popupWidth - 8))}px`,
        top: `${opensAbove ? top - 4 : bottom + 4}px`,
        width: `${popupWidth}px`,
        maxHeight: `${Math.max(0, Math.min(310, opensAbove ? above : below))}px`,
        transform: opensAbove ? "translateY(-100%)" : "none"
      });
    }
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [showPopup, inline]);

  useEffect(() => {
    if (hasOptions && active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, hasOptions]);

  function choose(option: PlaceSearchOption) {
    if (input.current?.matches(":disabled")) return;
    setEditing(false);
    setActive(-1);
    if (option.activate) { option.activate(); return; }
    if (onSelect) { onSelect(option); return; }
    onChange(option.label.slice(0, maxLength), option.point, option.approximate);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && showPopup) {
      event.preventDefault();
      setEditing(false);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (hasOptions) choose(options[active < 0 ? 0 : active]);
    } else if (hasOptions && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setActive((n) => event.key === "ArrowDown" ? (n + 1) % options.length : n <= 0 ? options.length - 1 : n - 1);
    }
  }

  const field = <input id={id} ref={input} type="text" disabled={disabled} role="combobox" aria-autocomplete="list" aria-expanded={hasOptions}
    aria-controls={hasOptions ? id + "-options" : undefined} aria-activedescendant={hasOptions && active >= 0 ? id + "-" + active : undefined}
    maxLength={maxLength} name={name} autoComplete="off" value={value} placeholder={placeholder ?? "Buscá ciudad, dirección o lugar"} required={required}
    onFocus={() => { if (inline || !hasPoint || routeOptions?.length) { setEditing(true); setActive(-1); } }}
    onBlur={event => {
      const group = event.currentTarget.closest("[data-place-search-group]");
      if (!group?.contains(event.relatedTarget)) setEditing(false);
    }} onKeyDown={handleKey} onChange={(e) => {
      setEditing(true); setActive(-1); setRemote(null); onChange(e.target.value, null);
    }} />;
  const suggestions = showPopup && (
    <div className={inline ? styles.inlinePopup + " " + styles.placePopup : styles.placePopup} ref={popup} onMouseDown={(e) => e.preventDefault()}>
      {hasOptions && <ul className={styles.placeOptions} role="listbox" aria-label="Sugerencias de lugares" id={id + "-options"} ref={list}>
        {options.map((o, i) => <li key={o.lodgingId ?? `${o.source}|${o.label}|${o.point?.join(",")}|${o.detail ?? ""}`} id={id + "-" + i} role="option" aria-selected={i === active}
          aria-label={o.detail ? `${o.label} · ${o.detail}` : o.label} onClick={() => choose(o)}>
          {o.label}{o.detail ? <small>{o.detail}</small> : o.approximate && <small>{!o.point ? "Sin marcador" : o.source === "reference" ? "Referencia de localidad" : "Ubicación aproximada"}</small>}
        </li>)}
      </ul>}
      {!hasOptions && <p role="status">{!result ? "Buscando lugares…" : result.failed
        ? "No se pudo completar la búsqueda. Podés marcar el punto en el mapa."
        : "Sin coincidencias. Probá con otra dirección o marcá el punto en el mapa."}</p>}
      {options.some(o => o.source !== "reference" && o.source !== "route") && <p className={styles.placeSources}>
        {options.some((o) => o.source === "locationiq") && <a href="https://locationiq.com" target="_blank" rel="noreferrer">LocationIQ</a>}
        {options.some(o => o.source === "municipal" && !o.lodgingId?.startsWith("nqn-")) && <a href="https://sanmartindelosandes.gob.ar/alojamientos/" target="_blank" rel="noreferrer">Turismo San Martín de los Andes</a>}
        {options.some(o => o.lodgingId?.startsWith("nqn-")) && <a href="https://turismo.neuquen.gob.ar/alojamientos/" target="_blank" rel="noreferrer">Turismo Neuquén</a>}
        {options.some(o => o.source === "georef") && <a href="https://www.argentina.gob.ar/georef" target="_blank" rel="noreferrer">GeoRef Argentina</a>}
        {options.some(o => o.source === "directory") && <a href="https://www.welcomeargentina.com/sanmartindelosandes/alojamientos.html" target="_blank" rel="noreferrer">Welcome Argentina</a>}
        {options.some(o => o.source === "locationiq" || o.source === "photon" || o.source === "osm") && <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>}
      </p>}
    </div>
  );
  return <>
    <label htmlFor={id} className={styles.placeControl}>
      <span className={placeholder ? "trip-search-label" : undefined}>{label}</span>
      {placeholder ? <span className="trip-search-chip">
        {airportLabel ? <IconoAvion /> : <IconoPin />}{field}
        {!inline && value && <span aria-hidden="true" className={styles.placeValue} data-value={airportLabel ?? value} />}
      </span> : field}
    </label>
    {suggestions && (inline ? suggestions : createPortal(suggestions, document.body))}
  </>;
}
