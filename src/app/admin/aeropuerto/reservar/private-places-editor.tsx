"use client";

import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent } from "react";
import { municipalLodgingsSource, suggestMunicipalLodgings } from "@/lib/airport/lodging-catalogue";
import { splitPlaceQuery } from "@/lib/airport/place-search-area";
import type { AirportPlaceSuggestion } from "@/lib/airport/place-suggestions";
import { fetchPlaceSuggestions } from "@/lib/airport/client-place-suggestions";
import { privatePassengerCount, type PrivateStop } from "@/lib/airport/private-transfer";
import { initialAirportCoverage, type PickupPoint } from "@/lib/airport/pickup-zone";
import { searchGoogleAirportPlaces, type GoogleSuggestion } from "@/lib/airport/google-place-search";
import { googlePickupConfigured } from "@/lib/airport/google-maps";
import { AirportDraggableMap } from "@/components/airport-draggable-map";
import { AirportGooglePickup } from "@/components/airport-google-pickup";
import { MapPointAddress } from "@/components/map-point-address";
import type { CreatorPlace } from "../../reservas/nueva/creator-places";
import "./private-places-editor.css";

type Place = AirportPlaceSuggestion | GoogleSuggestion;

function StopPlaceInput({ label, value, point, base, disabled, mapOpen, showMap, onChange }: {
  label: string; value: string; point?: PickupPoint | null; base?: CreatorPlace; disabled: boolean; mapOpen: boolean;
  showMap: () => void; onChange: (destination: string, point?: PickupPoint) => void;
}) {
  const id = useId();
  const [mode, setMode] = useState<"map" | "manual">(value && !point ? "manual" : "map");
  const [query, setQuery] = useState(value);
  const [editing, setEditing] = useState(false);
  const [matches, setMatches] = useState<Place[]>([]);
  const [active, setActive] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [resolving, setResolving] = useState<Place | null>(null);
  const [notice, setNotice] = useState("");
  const [approximate, setApproximate] = useState(false);
  const [google, setGoogle] = useState(googlePickupConfigured);
  const [reversePoint, setReversePoint] = useState<PickupPoint | null>(null);
  const token = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const term = editing && mode === "map" ? query.trim() : "";
  const withLocality = base && !splitPlaceQuery(term).context ? `${term}, ${base.name}` : term;
  const searchTerm = withLocality.length <= 160 ? withLocality : term;
  const canSearch = term.length >= 3 && term.length <= 160;
  const open = canSearch && matches.length > 0;

  useEffect(() => {
    if (!canSearch) return;
    const controller = new AbortController();
    const { signal } = controller;
    const local = suggestMunicipalLodgings(searchTerm).slice(0, 8);
    setMatches(local);
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        let remote: Place[] = [];
        if (google) remote = await searchGoogleAirportPlaces(searchTerm, token, signal, "private").catch(() => []);
        if (signal.aborted) return;
        if (!remote.length) {
          remote = await fetchPlaceSuggestions(searchTerm, "private", signal);
        }
        if (!signal.aborted) {
          setMatches([...new Map([...local, ...remote].map(place => [place.label, place])).values()].slice(0, 10));
          setActive(-1);
        }
      } catch {
        // El catálogo local sigue disponible durante una caída del proveedor.
      } finally {
        if (!signal.aborted) setSearching(false);
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [canSearch, searchTerm, google]);

  const resolved = useEffectEvent((name: string, location: PickupPoint | null, approximateLocation: boolean) => {
    setApproximate(approximateLocation);
    setResolving(null);
    if (location) {
      onChange(name, location);
      setNotice("");
    } else {
      setNotice("No encontramos el punto exacto. Marcalo en el mapa o anotá la dirección.");
    }
  });
  useEffect(() => {
    if (!resolving) return;
    const place = resolving;
    const controller = new AbortController();
    async function locate() {
      let location: PickupPoint | null = null;
      let approximateLocation = false;
      try {
        if (place.source === "google") {
          const selected = place.toPlace();
          await selected.fetchFields({ fields: ["location"] });
          approximateLocation = place.types.some(type => ["locality", "sublocality", "neighborhood", "route", "administrative_area_level_3"].includes(type));
          if (selected.location) location = [selected.location.lat(), selected.location.lng()];
        } else if (place.lodgingId) {
          const response = await fetch("/api/v1/airport/address", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: "lodging", id: place.lodgingId }),
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
          });
          if (response.ok) {
            const { match } = await response.json();
            if (match?.lodgingId === place.lodgingId) {
              location = match.point;
              approximateLocation = match.approximate;
            }
          }
        }
      } catch { /* Se puede marcar el punto o anotar la dirección. */ }
      if (!controller.signal.aborted) resolved(place.label.slice(0, 200), location, approximateLocation);
    }
    void locate();
    return () => controller.abort();
  }, [resolving]);

  useEffect(() => {
    if (open && active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function select(place: Place) {
    const name = place.label.slice(0, 200);
    const known = place.source !== "google" ? place.point : null;
    setQuery(name);
    setReversePoint(null);
    setEditing(false);
    setActive(-1);
    setNotice("");
    token.current = null;
    showMap();
    setApproximate(place.source !== "google" && place.approximate);
    if (known) {
      setResolving(null);
      onChange(name, known);
    } else {
      onChange("");
      setResolving(place);
    }
  }

  function mark(location: PickupPoint) {
    const needsAddress = !query.trim() || reversePoint !== null || /^Punto en el mapa \(-?\d/.test(query);
    const name = needsAddress ? `Punto en el mapa (${location.map(n => n.toFixed(5)).join(", ")})` : query.trim();
    setApproximate(false);
    setQuery(name);
    setResolving(null);
    setEditing(false);
    setNotice("");
    setReversePoint(needsAddress ? location : null);
    onChange(name, location);
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (open) select(matches[active < 0 ? 0 : active]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setEditing(false);
    } else if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setActive(current => event.key === "ArrowDown"
        ? (current + 1) % matches.length
        : (current <= 0 ? matches.length - 1 : current - 1));
    }
  }

  function changeMode(next: "manual" | "map") {
    setMode(next);
    setResolving(null);
    setReversePoint(null);
    setNotice("");
    setEditing(next === "map");
    onChange(next === "manual" ? query.trim() : "");
    if (next === "map") showMap();
  }

  const sources = new Set(matches.map(place =>
    place.source === "municipal" && place.lodgingId?.startsWith("nqn-") ? "provincial" : place.source));
  return <div className="private-place-input" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setEditing(false);
  }}>
    <label htmlFor={id}>{label}</label>
    {mode === "manual" ? <>
      <input id={id} type="text" maxLength={200} disabled={disabled} value={value}
        placeholder="Anotá la dirección y la localidad"
        onChange={e => { setQuery(e.target.value); onChange(e.target.value); }} />
      <small>Dirección anotada sin punto en el mapa.</small>
      <button type="button" className="private-place-map-action" disabled={disabled}
        onClick={() => changeMode("map")}>Buscar en el mapa</button>
    </> : <>
      <input id={id} type="text" role="combobox" aria-autocomplete="list" aria-expanded={open}
        aria-controls={open ? id + "-options" : undefined}
        aria-activedescendant={open && active >= 0 ? id + "-" + active : undefined}
        autoComplete="off" maxLength={200} disabled={disabled} placeholder="Hotel, dirección o localidad"
        value={query} onKeyDown={keyDown} onFocus={() => { showMap(); if (!point && !resolving) setEditing(true); }}
        onChange={event => {
          setMatches([]); setActive(-1); setEditing(true); setQuery(event.target.value);
          setResolving(null); setReversePoint(null); setNotice(""); onChange("");
        }} />
      {open && <>
        <ul className="private-place-options" ref={list} id={id + "-options"} role="listbox" aria-label="Sugerencias de lugares">
          {matches.map((place, i) => <li key={place.source + place.label} id={id + "-" + i} role="option"
            aria-selected={i === active} onMouseDown={event => event.preventDefault()}
            onClick={() => select(place)}>{place.label}</li>)}
        </ul>
        <div className="private-place-sources">
          {sources.has("google") && <span translate="no">Google Maps</span>}
          {sources.has("municipal") && <a href={municipalLodgingsSource} target="_blank" rel="noreferrer">Turismo San Martín de los Andes</a>}
          {sources.has("provincial") && <a href="https://turismo.neuquen.gob.ar/alojamientos/" target="_blank" rel="noreferrer">Turismo Neuquén</a>}
          {sources.has("georef") && <a href="https://www.argentina.gob.ar/georef" target="_blank" rel="noreferrer">GeoRef Argentina</a>}
          {sources.has("locationiq") && <a href="https://locationiq.com" target="_blank" rel="noreferrer">LocationIQ</a>}
          {(sources.has("photon") || sources.has("locationiq")) && <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>}
        </div>
      </>}
      {canSearch && !open && <small role="status">{searching ? "Buscando lugares…" : "Sin coincidencias. Podés marcar el punto o anotar la dirección."}</small>}
      {resolving && <small role="status">Ubicando el lugar en el mapa…</small>}
      {notice && <small role="status">{notice}</small>}
      <button type="button" className="private-place-map-action" disabled={disabled} onClick={() => changeMode("manual")}>Anotar dirección</button>
      {point && approximate && <small role="status">Ubicación aproximada. Podés ajustar el marcador hasta la entrada.</small>}
      {mapOpen ? <div className="private-place-map">
        {google ? <AirportGooglePickup coverage={initialAirportCoverage} point={point ?? null} reference={null} initialCenter={base?.point}
          approximate={approximate} disabled={disabled} onPoint={mark} onUnavailable={() => setGoogle(false)} />
        : <AirportDraggableMap point={point ?? null} initialView={base?.point && { center: base.point, zoom: 14 }}
            approximate={approximate} pointHint="Arrastrá el marcador o tocá el mapa para ajustar el punto." disabled={disabled}
            onMove={location => { mark(location); return true; }} onSelect={mark} />}
        {point && reversePoint === point && <MapPointAddress scope="private" point={point} onResult={address => {
          if (address) { const name = address.slice(0, 200); setQuery(name); onChange(name, point); }
        }} />}
      </div> : <button type="button" className="private-place-map-action" disabled={disabled} onClick={showMap}>Ubicar en el mapa</button>}
    </>}
  </div>;
}

export function PrivatePlacesEditor({ stops, direction, disabled, base, onChange }: {
  stops: PrivateStop[]; direction: "ARRIVAL" | "DEPARTURE"; disabled: boolean; base?: CreatorPlace; onChange: (stops: PrivateStop[]) => void;
}) {
  const total = privatePassengerCount(stops);
  const rows = useRef<HTMLDivElement>(null);
  const focusNew = useRef(false);
  const nextKey = useRef(stops.length);
  const [keys, setKeys] = useState(() => stops.map((_, i) => i));
  const [mapRow, setMapRow] = useState(0);
  useEffect(() => {
    if (!focusNew.current) return;
    rows.current?.lastElementChild?.querySelector<HTMLInputElement>('[role="combobox"]')?.focus();
    focusNew.current = false;
  }, [stops.length]);

  function update(index: number, patch: Partial<PrivateStop>) {
    onChange(stops.map((stop, i) => i === index ? { ...stop, ...patch } : stop));
  }
  return <div className="private-places-editor">
    <div className="private-place-rows" ref={rows}>
      {stops.map((stop, i) => <div className="private-place-row" key={keys[i]}>
        <StopPlaceInput label={`${direction === "ARRIVAL" ? "Destino" : "Origen"} ${i + 1}`}
          value={stop.destination} point={stop.point} base={base} disabled={disabled} mapOpen={mapRow === keys[i]} showMap={() => setMapRow(keys[i])}
          onChange={(destination, point) => update(i, { destination, point })} />
        <label className="private-place-pax">Pasajeros
          <input aria-label={`Pasajeros en la parada ${i + 1}`} type="number" inputMode="numeric" min={1} max={24}
            value={stop.passengers || ""} disabled={disabled} onChange={e => update(i, { passengers: Number(e.target.value) })} />
        </label>
        {stops.length > 1 && <button type="button" className="private-place-remove" disabled={disabled}
          aria-label={`Quitar parada ${i + 1}`} title={`Quitar parada ${i + 1}`}
          onClick={() => {
            const remaining = keys.filter((_, n) => n !== i);
            setKeys(remaining);
            if (mapRow === keys[i]) setMapRow(remaining[0]);
            onChange(stops.filter((_, n) => n !== i));
          }}>×</button>}
      </div>)}
    </div>
    <div className="private-places-footer">
      <button type="button" className="ghost-button" disabled={disabled || total >= 24 || stops.length >= 24}
        onClick={() => {
          focusNew.current = true;
          const key = nextKey.current++;
          setKeys([...keys, key]);
          setMapRow(key);
          onChange([...stops, { destination: "", passengers: 1 }]);
        }}><span aria-hidden="true">+</span> Agregar parada</button>
      <span>{total} {total === 1 ? "pasajero" : "pasajeros"}</span>
    </div>
  </div>;
}
