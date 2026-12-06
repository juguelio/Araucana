"use client";

import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAirportSwapGuard } from "../../aeropuerto/reservar/airport-swap-guard";
import { RoutePlacePicker } from "@/components/route-place-picker";
import { fetchPlaceSuggestions, searchSharedPlaces, resolveGoogleSuggestion, type AirportSearchOption } from "@/lib/airport/client-place-suggestions";
import type { GoogleSuggestion } from "@/lib/airport/google-place-search";
import { googlePickupConfigured } from "@/lib/airport/google-maps";
import { catalogueLodgings, lodgingDisplayName, suggestMunicipalLodgings } from "@/lib/airport/lodging-catalogue";
import type { AirportPlaceSuggestion } from "@/lib/airport/place-suggestions";
import { terminalConocida } from "@/lib/booking/terminals";
import { claveDeLugar } from "@/lib/booking/place-names";
import { suggestRouteMapPlaces } from "@/lib/operations/route-map-places";
import { airport, airportDirection, creatorHref, creatorServices, fromSuggestion, routePlace, sanMartin, type CreatorPlace, type CreatorService, type FlightField } from "./creator-places";
import type { Lugar } from "./viaje-utils";
import styles from "./creator-search.module.css";

type Side = "from" | "to";
type Props = {
  from?: CreatorPlace; to?: CreatorPlace; service?: CreatorService; explicit?: CreatorService;
  origins: Lugar[]; destinations: Lugar[];
};
type Option = { place: CreatorPlace; detail: string; google?: GoogleSuggestion };
const lodgings = new Map(catalogueLodgings.map(l => [l.id, l]));
const sourceDetails: Record<AirportPlaceSuggestion["source"], string> = {
  establishment: "Alojamiento", municipal: "Alojamiento", georef: "GeoRef", osm: "OpenStreetMap",
  locationiq: "LocationIQ · OpenStreetMap", photon: "OpenStreetMap"
};

function searchOptions(query: string, places: Lugar[], matches: AirportSearchOption[]) {
  const term = claveDeLugar(query);
  const aliases = new Set(suggestRouteMapPlaces(query).map(p => claveDeLugar(p.name)));
  const options: Option[] = [];
  const seen = new Set<string>();
  function add(place: CreatorPlace, detail: string, google?: GoogleSuggestion) {
    const key = place.lodgingId ?? [claveDeLugar(place.label), place.point?.join(",")].join("|");
    if (!seen.has(key)) { seen.add(key); options.push({ place, detail, google }); }
  }
  for (const p of [{ nombre: airport.name, salidas: 0 }, ...places]) {
    const terminal = terminalConocida(p.nombre);
    const byTerminal = Boolean(term && terminal && claveDeLugar(terminal).includes(term));
    if (term && !byTerminal && !claveDeLugar(p.nombre).includes(term) && !aliases.has(claveDeLugar(p.nombre))) continue;
    const place = routePlace(p.nombre, p.point);
    const detail = p.salidas ? `${p.salidas} ${p.salidas === 1 ? "salida con lugar" : "salidas con lugar"}` : "Lugar del recorrido";
    add(place, place.kind === "airport" ? "Vuelos de Chapelco" : byTerminal && terminal ? terminal : detail);
  }
  if (term.length >= 3) {
    for (const match of [...suggestMunicipalLodgings(query), ...matches]) {
      if (match.source === "google") {
        const place = fromSuggestion({ label: match.label, point: null, source: "google", precision: "none", approximate: true }, places);
        if (match.types.includes("lodging")) place.kind = "lodging";
        add(place, "Google Maps", match);
        continue;
      }
      const lodging = match.lodgingId ? lodgings.get(match.lodgingId) : undefined;
      const place = fromSuggestion(match, places, lodging && lodgingDisplayName(lodging));
      add(place, lodging ? lodging.address : sourceDetails[match.source]);
    }
    for (const reference of suggestRouteMapPlaces(query)) add(routePlace(reference.name, reference.coords), "Lugar de referencia");
  }
  return options;
}

function Endpoint({ side, selected, choices, worldwide, pending, onSelect }: {
  side: Side; selected?: CreatorPlace; choices: Lugar[]; worldwide: boolean; pending: boolean;
  onSelect: (place: CreatorPlace | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [locating, setLocating] = useState(false);
  const selection = useRef<AbortController | null>(null);
  const [active, setActive] = useState(-1);
  const googleToken = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [locationError, setLocationError] = useState("");
  const [remote, setRemote] = useState<{ query: string; matches: AirportSearchOption[]; failed?: boolean }>();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const id = useId();
  const query = term.trim();
  const result = remote?.query === query ? remote : undefined;
  const options = open ? searchOptions(query, choices, result?.matches ?? []) : [];
  const campo = side === "from" ? "desde" : "hacia";
  const title = side === "from" ? "Desde" : "Hacia";
  const mapLabel = selected?.label ?? "";

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    function closeOutside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      selection.current?.abort();
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!open || query.length < 3) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const matches = worldwide
          ? await fetchPlaceSuggestions(query, "worldwide", controller.signal)
          : await searchSharedPlaces(query, googlePickupConfigured, googleToken, controller.signal);
        if (!controller.signal.aborted) setRemote({ query, matches });
      } catch {
        if (!controller.signal.aborted) setRemote({ query, matches: [], failed: true });
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, open, worldwide]);

  function close() { setOpen(false); trigger.current?.focus(); }
  async function choose(place: CreatorPlace | undefined, google?: GoogleSuggestion) {
    selection.current?.abort();
    googleToken.current = null;
    if (place && google) {
      const controller = new AbortController();
      selection.current = controller;
      setLocating(true);
      try {
        const location = await resolveGoogleSuggestion(google);
        if (controller.signal.aborted) return;
        place = { ...place, ...location };
      } catch {
        if (controller.signal.aborted) return;
        setLocating(false);
        setLocationError("No pudimos ubicar esa opción. Podés elegir otra o usar la dirección escrita.");
        return;
      }
    }
    if (place?.lodgingId && !place.point) {
      const controller = new AbortController();
      selection.current = controller;
      setLocating(true);
      try {
        const response = await fetch("/api/v1/airport/address", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "lodging", id: place.lodgingId }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3500)])
        });
        const match: AirportPlaceSuggestion | undefined = response.ok ? (await response.json()).match : undefined;
        if (match?.lodgingId === place.lodgingId && match?.point) {
          place = fromSuggestion(match, choices, place.name);
        }
      } catch { /* La dirección del catálogo se puede confirmar en el mapa. */ }
      if (controller.signal.aborted) return;
    }
    setLocating(false);
    close();
    onSelect(place);
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.nativeEvent.isComposing || !options.length) return;
    if (event.key === "Enter") {
      event.preventDefault();
      const option = options[active] ?? options[0];
      void choose(option.place, option.google);
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? (active + 1) % options.length : (active <= 0 ? options.length : active) - 1;
      setActive(next);
      document.getElementById(id + "-" + next)?.scrollIntoView({ block: "nearest" });
    }
  }

  return <div ref={container} className={`trip-search-place ${styles.endpoint}`}>
    <button ref={trigger} className={styles.field} type="button" data-campo={campo} aria-label={title} aria-describedby={id + "-value"}
      aria-expanded={open} disabled={pending} onClick={() => { setOpen(!open); setTerm(""); setLocating(false); setLocationError(""); setRemote(undefined); setActive(-1); }}>
      <span>{title}</span><strong id={id + "-value"}>{selected?.name ?? (side === "from" ? "Elegir origen" : "Elegir destino")}</strong>
    </button>
    {open && <div className={styles.popover} onBlur={e => {
      if (e.relatedTarget && !container.current?.contains(e.relatedTarget as Node)) setOpen(false);
    }}>
      <input ref={input} type="search" role="combobox" aria-label={side === "from" ? "Buscar origen" : "Buscar destino"}
        autoComplete="off" aria-autocomplete="list" aria-expanded={true} aria-controls={id}
        aria-activedescendant={active >= 0 ? id + "-" + active : undefined} maxLength={160}
        placeholder="Hotel, dirección, localidad o parada" value={term} onKeyDown={keyDown}
        onChange={e => { selection.current?.abort(); setLocating(false); setLocationError(""); setTerm(e.target.value); setActive(-1); }} />
      <div className={styles.list} role="listbox" id={id} aria-label={title}>
        {options.map(({ place, detail, google }, index) => <button type="button" role="option" id={id + "-" + index}
          tabIndex={-1} onMouseDown={e => e.preventDefault()} aria-selected={index === active} key={place.lodgingId ?? [place.label, place.point].join("|")}
          className={styles.option} onClick={() => choose(place, google)}>
          <strong>{place.kind === "address" ? place.label : place.name}</strong><small>{detail}</small>
        </button>)}
      </div>
      {locating && <small role="status">Ubicando el lugar…</small>}
      {locationError && <small role="status">{locationError}</small>}
      {query.length >= 3 && !result && !locating && <small role="status">Buscando direcciones…</small>}
      {query.length >= 3 && result && !options.length && <small role="status">{result.failed ? "No pudimos consultar direcciones." : "Sin coincidencias."}</small>}
      {query.length >= 3 && <button type="button" className={styles.action} onClick={() => choose({ kind: "address", name: query, label: query })}>Usar «{query}» como dirección</button>}
      {selected && <button type="button" className={styles.action} onClick={() => choose(undefined)}>Quitar {side === "from" ? "origen" : "destino"}</button>}
    </div>}
    <RoutePlacePicker names={[...new Set([...(mapLabel ? [mapLabel] : []), ...choices.map(p => p.nombre)])]} current={mapLabel} field={campo}
      pointFor={name => selected && name === mapLabel ? selected.point : choices.find(p => p.nombre === name)?.point}
      onChoose={name => choose(selected && name === mapLabel ? selected : routePlace(name, choices.find(p => p.nombre === name)?.point))} />
  </div>;
}

export function CreatorSearch({ from, to, service, explicit, origins, destinations }: Props) {
  const router = useRouter();
  const { requestSwap } = useAirportSwapGuard();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const servicesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = servicesRef.current;
    const creator = bar?.closest<HTMLElement>(".alta-pagina");
    const sidebar = creator?.closest(".admin-layout")?.querySelector<HTMLElement>(".admin-sidebar");
    if (!bar || !creator || !sidebar) return;
    // El menú de administración se fija arriba en móvil y puede cambiar de altura con el zoom.
    const updateOffsets = () => {
      const navHeight = getComputedStyle(sidebar).position === "sticky" ? sidebar.offsetHeight : 0;
      creator.style.setProperty("--creator-nav-height", navHeight + "px");
      creator.style.setProperty("--creator-services-height", bar.offsetHeight + "px");
    };
    updateOffsets();
    const observer = new ResizeObserver(updateOffsets);
    observer.observe(sidebar);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  function go(a?: CreatorPlace, b?: CreatorPlace, selected?: CreatorService, keep: FlightField[] = []) {
    const href = creatorHref(new URLSearchParams(params), { from: a, to: b }, selected, keep);
    start(() => router.push(href, { scroll: false }));
  }
  function chooseService(next: CreatorService) {
    if (next === service) return;
    let a = from;
    let b = to;
    if (next === "aeropuerto" && a?.kind !== "airport" && b?.kind !== "airport") {
      if (!b) { a ??= sanMartin; b = airport; }
      else if (!a) a = airport;
    }
    go(a, b, next);
  }
  function chooseEndpoint(a?: CreatorPlace, b?: CreatorPlace) {
    const hasAirport = a?.kind === "airport" || b?.kind === "airport";
    const changedService = explicit === "regular" && hasAirport
      || explicit === "aeropuerto" && !hasAirport && Boolean(a && b);
    const direction = airportDirection(a, b);
    const sameAirportLeg = service === "aeropuerto" && direction && direction === airportDirection(from, to);
    const clearService = changedService || (explicit === "aeropuerto" && !a && !b);
    go(a, b, clearService ? undefined : explicit, sameAirportLeg ? ["tramos", "vuelo", "abrir"] : []);
  }
  function swap() {
    requestSwap(() => go(to, from, explicit, service === "aeropuerto" ? ["tramos"] : []));
  }
  const worldwide = explicit === "especial" || explicit === "excursion";
  return <>
    <div ref={servicesRef} className={styles.services} role="group" aria-label="Servicios" aria-busy={pending}>
      {Object.entries(creatorServices).map(([key, label]) => (
        <button type="button" key={key} className="ghost-button" aria-pressed={service === key}
          disabled={pending} onClick={() => chooseService(key as CreatorService)}>{label}</button>
      ))}
    </div>
    <section className={styles.search} aria-label="Recorrido y servicio" aria-busy={pending}>
      <div className={styles.fields}>
        <Endpoint side="from" selected={from} choices={origins} worldwide={worldwide} pending={pending} onSelect={p => chooseEndpoint(p, to)} />
        <button className={styles.swap} type="button" aria-label="Invertir origen y destino" disabled={pending || (!from && !to)} onClick={swap}>⇄</button>
        <Endpoint side="to" selected={to} choices={destinations} worldwide={worldwide} pending={pending} onSelect={p => chooseEndpoint(from, p)} />
      </div>
    </section>
  </>;
}
