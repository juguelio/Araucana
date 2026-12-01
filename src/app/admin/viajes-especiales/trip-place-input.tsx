import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { fetchPlaceSuggestions } from "@/lib/airport/client-place-suggestions";
import type { AirportPlaceSuggestion } from "@/lib/airport/place-suggestions";
import { suggestRouteMapPlaces } from "@/lib/operations/route-map-places";
import type { TripCoordinates } from "@/lib/special-trips/data";
import styles from "./trip-form.module.css";

type Props = {
  label: string;
  value: string;
  hasPoint: boolean;
  required?: boolean;
  placeholder?: string;
  onChange: (name: string, point: TripCoordinates | null) => void;
};

type Option = { label: string; point: TripCoordinates; source: AirportPlaceSuggestion["source"] | "reference"; approximate: boolean };
type Remote = { query: string; options: Option[]; failed?: boolean };

export function TripPlaceInput({ label, value, hasPoint, required, placeholder, onChange }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [editing, setEditing] = useState(false);
  const [remote, setRemote] = useState<Remote | null>(null);
  const [active, setActive] = useState(-1);
  const term = editing ? value.trim() : "";
  const searching = term.length >= 3 && term.length <= 160;
  const result = remote?.query === term ? remote : null;
  const options: Option[] = searching ? suggestRouteMapPlaces(term).slice(0, 4).map((place) => ({
    label: place.name, point: place.coords, source: "reference", approximate: true
  })) : [];
  for (const option of result?.options ?? []) {
    if (!options.some((o) => o.label === option.label && o.point[0] === option.point[0] && o.point[1] === option.point[1])) options.push(option);
  }
  const hasOptions = searching && options.length > 0;

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const matches = await fetchPlaceSuggestions(term, "worldwide", controller.signal);
        if (!controller.signal.aborted) setRemote({ query: term, options: matches.flatMap((m) => m.point ? [{ ...m, point: m.point }] : []) });
      } catch {
        if (!controller.signal.aborted) setRemote({ query: term, options: [], failed: true });
      }
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [searching, term]);

  // El formulario tiene varias grillas y paneles. Anclar la lista al campo en el viewport evita que la recorten.
  useLayoutEffect(() => {
    if (!searching) return;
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
  }, [searching]);

  useEffect(() => {
    if (hasOptions && active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, hasOptions]);

  function choose(option: Option) {
    if (input.current?.matches(":disabled")) return;
    setEditing(false);
    setActive(-1);
    onChange(option.label.slice(0, 500), option.point);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && searching) {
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

  const field = <input id={id} ref={input} type="text" role="combobox" aria-autocomplete="list" aria-expanded={hasOptions}
    aria-controls={hasOptions ? id + "-options" : undefined} aria-activedescendant={hasOptions && active >= 0 ? id + "-" + active : undefined}
    maxLength={500} autoComplete="off" value={value} placeholder={placeholder} required={required}
    onFocus={() => { if (!hasPoint) { setEditing(true); setActive(-1); } }}
    onBlur={() => setEditing(false)} onKeyDown={handleKey} onChange={(e) => {
      setEditing(true); setActive(-1); setRemote(null); onChange(e.target.value, null);
    }} />;
  return <>
    <label htmlFor={id} className={styles.placeControl}>
      <span className={placeholder ? "trip-search-label" : undefined}>{label}</span>
      {placeholder ? <span className="trip-search-chip">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>{field}
      </span> : field}
    </label>
    {searching && createPortal(<div className={styles.placePopup} ref={popup} onMouseDown={(e) => e.preventDefault()}>
      {hasOptions && <ul className={styles.placeOptions} role="listbox" aria-label="Sugerencias de lugares" id={id + "-options"} ref={list}>
        {options.map((o, i) => <li key={`${o.label}|${o.point.join(",")}`} id={id + "-" + i} role="option" aria-selected={i === active}
          aria-label={o.label} onClick={() => choose(o)}>
          {o.label}{o.approximate && <small>{o.source === "reference" ? "Referencia de localidad" : "Ubicación aproximada"}</small>}
        </li>)}
      </ul>}
      {!hasOptions && <p role="status">{!result ? "Buscando lugares…" : result.failed
        ? "No se pudo completar la búsqueda. Podés escribir el lugar o ubicarlo en el mapa."
        : "Sin coincidencias. Podés escribir el lugar o ubicarlo en el mapa."}</p>}
      {result && result.options.length > 0 && <p className={styles.placeSources}>
        {result.options.some((o) => o.source === "locationiq") && <a href="https://locationiq.com" target="_blank" rel="noreferrer">LocationIQ</a>}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
      </p>}
    </div>, document.body)}
  </>;
}
