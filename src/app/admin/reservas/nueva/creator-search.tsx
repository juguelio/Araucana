"use client";

import { useCallback, useEffect, useId, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAirportSwapGuard } from "../../aeropuerto/reservar/airport-swap-guard";
import { BookingRouteFieldsContext, type AirportEndpointProps } from "@/components/booking-route-panel";
import { IconoAvion, IconoPin } from "@/components/route-place-icons";
import { RoutePlacePicker } from "@/components/route-place-picker";
import { airport, airportDirection, airportEndpoints, creatorHref, creatorServices, baseChoices, matchingBases, matchingCreatorChoices, otherAirportBase, routePlace, sma, specialAirportRoute, type CreatorChoice, type CreatorNavigation, type CreatorPlace, type CreatorService } from "./creator-places";
import type { Leg } from "@/lib/special-trips/data";
import type { PlaceSearchOption } from "@/components/place-search-input";
import { mismoLugar } from "@/lib/booking/place-names";
import type { Lugar } from "./viaje-utils";
import styles from "./creator-search.module.css";

type Side = "from" | "to";
type Props = {
  from?: CreatorPlace; to?: CreatorPlace; service?: CreatorService; explicit?: CreatorService;
  regularConnections: { origin: Lugar; destinations: Lugar[] }[];
  origins: Lugar[]; destinations: Lugar[]; hasRegularRoute: boolean; children: ReactNode;
};
function Endpoint({ side, selected, choices, specialBases, airportGround, pending, open, showMap, onOpenChange, onSelect, onSpecial, children }: {
  children?: ReactNode;
  side: Side; selected?: CreatorPlace; choices: Lugar[]; specialBases?: Lugar[]; airportGround: boolean; pending: boolean;
  open: boolean; showMap: boolean; onOpenChange: (side: Side | null) => void;
  onSelect: (place: CreatorPlace | undefined) => void;
  onSpecial: (side: Side, name: string) => void;
}) {
  const [term, setTerm] = useState("");
  const [active, setActive] = useState(-1);
  const setOpen = useCallback((show: boolean) => {
    setTerm("");
    setActive(-1);
    onOpenChange(show ? side : null);
  }, [onOpenChange, side]);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const id = useId();
  const options = open ? matchingCreatorChoices(term, choices, airportGround ? undefined : specialBases) : [];
  const campo = side === "from" ? "desde" : "hacia";
  const title = side === "from" ? "Desde" : "Hacia";

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    function closeOutside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open, setOpen]);

  function close() { setOpen(false); trigger.current?.focus(); }
  function choose(base?: CreatorChoice) {
    close();
    if (base?.special) onSpecial(side, base.nombre);
    else onSelect(base ? routePlace(base.nombre, base.point) : undefined);
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (options.length) choose(options[active] ?? options[0]);
      return;
    }
    if (!options.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = event.key === "ArrowDown" ? (active + 1) % options.length : (active <= 0 ? options.length : active) - 1;
      setActive(next);
      document.getElementById(id + "-" + next)?.scrollIntoView({ block: "nearest" });
    }
  }

  return <div ref={container} className={children ? styles.airportEndpoint : `trip-search-place ${styles.endpoint}`}>
    <button ref={trigger} className="trip-search-field trip-search-place" data-abierto={open || undefined} type="button" data-campo={campo}
      aria-label={title} aria-describedby={id + "-value"}
      aria-expanded={open} disabled={pending} onClick={() => setOpen(!open)}>
      {children ? <><span className="sr-only" id={id + "-value"}>{selected?.name}</span>{children}</> :
        <>
          <span className="trip-search-label">{title}</span>
          <span className="trip-search-chip">
            {selected?.kind === "airport" ? <IconoAvion /> : <IconoPin />}
            <span id={id + "-value"}>{selected?.name ?? (side === "from" ? "Elegir origen" : "Elegir destino")}</span>
          </span>
        </>}
    </button>
    {open && <div className={styles.popover} onBlur={e => {
      if (e.relatedTarget && !container.current?.contains(e.relatedTarget as Node)) setOpen(false);
    }}>
      <input ref={input} type="search" role="combobox" aria-label={side === "from" ? "Buscar origen" : "Buscar destino"}
        autoComplete="off" aria-autocomplete="list" aria-expanded={true} aria-controls={id}
        aria-activedescendant={active >= 0 ? id + "-" + active : undefined} maxLength={160}
        placeholder="Buscar una base del recorrido" value={term} onKeyDown={keyDown}
        onChange={e => { setTerm(e.target.value); setActive(-1); }} />
      <div className={styles.list} role="listbox" id={id} aria-label={title}>
        {options.map((base, index) => <button type="button" role="option" id={id + "-" + index}
          tabIndex={-1} onMouseDown={e => e.preventDefault()} aria-selected={index === active} key={base.nombre}
          className={styles.option} data-current={base.nombre === selected?.name || undefined} onClick={() => choose(base)}>
          <span className="trip-search-option-icon">{base.nombre === airport.name ? <IconoAvion /> : <IconoPin />}</span>
          <span className="trip-search-option-text"><strong>{base.nombre}</strong>
          <small>{airportGround ? (base.nombre === sma ? "Compartido o privado" : "Traslado privado de aeropuerto")
            : base.special ? "Viaje especial" : base.nombre === airport.name ? "Vuelos de Chapelco" : base.salidas
            ? `${base.salidas} ${base.salidas === 1 ? "salida con lugar" : "salidas con lugar"}` : "Base del recorrido"}</small></span>
          {base.nombre === selected?.name && <span className="trip-search-tick" aria-hidden="true">✓</span>}
        </button>)}
      </div>
      {!options.length && <small role="status">No hay bases que coincidan.</small>}
      {!options.length && specialBases && term.trim() && <button type="button" className={styles.option}
        onClick={() => choose(airportGround ? { nombre: otherAirportBase, salidas: 0 } : { nombre: term.trim(), salidas: 0, special: true })}>
        <span className="trip-search-option-icon"><IconoPin /></span>
        <span className="trip-search-option-text"><strong>{airportGround ? otherAirportBase : `Usar «${term.trim()}»`}</strong>
        <small>{airportGround ? "Traslado privado de aeropuerto" : "Viaje especial"}</small></span>
      </button>}
      {selected && <button type="button" className={styles.action} onClick={() => choose(undefined)}>Quitar {side === "from" ? "origen" : "destino"}</button>}
    </div>}
    {showMap && <RoutePlacePicker names={choices.map(base => base.nombre)} current={selected?.name ?? ""} field={campo}
      pointFor={name => choices.find(base => base.nombre === name)?.point}
      onChoose={name => {
        const base = choices.find(item => item.nombre === name);
        if (base) choose(base);
      }} />}
  </div>;
}

export function CreatorSearch({ from, to, service, explicit, origins, destinations, regularConnections, hasRegularRoute, children }: Props) {
  const router = useRouter();
  const { requestSwap } = useAirportSwapGuard();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [openSide, setOpenSide] = useState<Side | null>(null);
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
  function go(a?: CreatorPlace, b?: CreatorPlace, selected?: CreatorService, options?: CreatorNavigation) {
    const href = creatorHref(new URLSearchParams(params), { from: a, to: b }, selected, options);
    start(() => router.push(href, { scroll: false }));
  }
  function chooseService(next: CreatorService) {
    if (next === service && (next !== "aeropuerto" || airportDirection(from, to))) return;
    const places = next === "aeropuerto" ? airportEndpoints(from, to, params.get("sentido")) : { from, to };
    const airportSide = from?.kind === "airport" ? "from" : to?.kind === "airport" ? "to" : null;
    if (next === "regular" && from && to && !airportSide && !hasRegularRoute) {
      setOpenSide("to");
      go(from, undefined, next);
      return;
    }
    setOpenSide(next === "regular" ? airportSide : null);
    go(places.from, places.to, next, { openFirstFlight: next === "aeropuerto" && service === "regular" });
  }
  function onSpecialRoute(leg: Leg, date: string) {
    const places = specialAirportRoute(leg.origin, leg.destination, leg.originPoint, leg.destinationPoint);
    if (!places) return false;
    const query = new URLSearchParams(params);
    if (date) query.set("date", date);
    start(() => router.push(creatorHref(query, places, "aeropuerto"), { scroll: false }));
    return true;
  }
  function specialPlaceOptions(field: "origin" | "destination", query: string, opposite: string, date: string, allowRegular: boolean): PlaceSearchOption[] {
    const isOrigin = field === "origin";
    const other = routePlace(opposite);
    const candidates = regularConnections.flatMap(({ origin, destinations }) => {
      if (!isOrigin) return !opposite.trim() || mismoLugar(routePlace(origin.nombre).name, other.name) ? destinations : [];
      return !opposite.trim() || destinations.some(stop => mismoLugar(stop.nombre, other.name)) ? [origin] : [];
    });
    const paired = Boolean(opposite.trim()) && allowRegular;
    return matchingBases(query, baseChoices(candidates)).flatMap(base => {
      const place = routePlace(base.nombre, base.point);
      const special: PlaceSearchOption = { label: base.nombre, point: place.point ?? null, source: "route",
        approximate: true, detail: paired ? "Viaje especial" : "Parada del recorrido" };
      if (!paired) return [special];
      return [{ ...special, detail: "Transporte público", activate: () => {
        const search = new URLSearchParams(params);
        if (date) search.set("date", date);
        const places = isOrigin ? { from: place, to: other } : { from: other, to: place };
        start(() => router.push(creatorHref(search, places, "regular"), { scroll: false }));
      } }, special];
    });
  }

  function chooseSpecial(side: Side, name: string) {
    const isOrigin = side === "from";
    go(isOrigin ? undefined : from, isOrigin ? to : undefined, "especial", {
      specialPlace: { field: isOrigin ? "origenEspecial" : "destinoEspecial", name }
    });
  }
  function chooseEndpoint(a?: CreatorPlace, b?: CreatorPlace) {
    const hasAirport = a?.kind === "airport" || b?.kind === "airport";
    const changedService = explicit === "regular" && hasAirport
      || explicit === "aeropuerto" && !hasAirport && Boolean(a && b);
    const direction = airportDirection(a, b);
    const sameAirportLeg = service === "aeropuerto" && direction && direction === airportDirection(from, to);
    const clearService = changedService || (explicit === "aeropuerto" && !a && !b);
    go(a, b, clearService ? undefined : explicit, sameAirportLeg ? { keep: ["tramos", "vuelo", "abrir"] } : undefined);
  }
  function restoreSharedAirportRoute() {
    const places = airportEndpoints(undefined, undefined, airportDirection(from, to));
    setOpenSide(null);
    chooseEndpoint(places.from, places.to);
  }
  function swap() {
    requestSwap(() => go(to, from, explicit, { swap: true, keep: service === "aeropuerto" ? ["tramos"] : [] }));
  }
  const showMap = service !== "aeropuerto" && service !== "regular";
  const specialBases = !service || service === "regular" || service === "aeropuerto" ? origins : undefined;
  function airportField({ side, stop, open, onOpenChange, children }: AirportEndpointProps) {
    const groundBase = from?.kind === "airport" ? to : from;
    const ground: CreatorPlace | undefined = stop?.destination
      ? { kind: "private-stop", name: stop.destination, point: stop.point ?? undefined } : groundBase;
    const isOrigin = side === "from";
    function change(place?: CreatorPlace) {
      if (place?.kind === "airport") return;
      go(isOrigin ? place : ground, isOrigin ? ground : place);
    }
    return <Endpoint side={side} selected={airport} choices={from?.kind === "airport" ? origins : destinations}
      specialBases={specialBases} airportGround={false} pending={pending} open={open} showMap={false}
      onOpenChange={onOpenChange} onSelect={change} onSpecial={(_, name) => {
        go(isOrigin ? undefined : ground, isOrigin ? ground : undefined, "especial", {
          specialPlace: { field: isOrigin ? "origenEspecial" : "destinoEspecial", name }
        });
      }}>{children}</Endpoint>;
  }
  const fields = (
    <div className={styles.fields}>
      <Endpoint side="from" selected={from} choices={origins} specialBases={specialBases} onSpecial={chooseSpecial} pending={pending} showMap={showMap}
        airportGround={service === "aeropuerto" && to?.kind === "airport"}
        open={!pending && openSide === "from"} onOpenChange={setOpenSide} onSelect={p => chooseEndpoint(p, to)} />
      <button className={styles.swap} type="button" aria-label="Invertir origen y destino" disabled={pending || (!from && !to)} onClick={swap}>⇄</button>
      <Endpoint side="to" selected={to} choices={destinations} specialBases={specialBases} onSpecial={chooseSpecial} pending={pending} showMap={showMap}
        airportGround={service === "aeropuerto" && from?.kind === "airport"}
        open={!pending && openSide === "to"} onOpenChange={setOpenSide} onSelect={p => chooseEndpoint(from, p)} />
    </div>
  );
  return <>
    <div ref={servicesRef} className={styles.services} role="group" aria-label="Servicios" aria-busy={pending}>
      {Object.entries(creatorServices).map(([key, label]) => (
        <button type="button" key={key} className="ghost-button" aria-pressed={service === key}
          disabled={pending} onClick={() => chooseService(key as CreatorService)}>
          {label}{key === "aeropuerto" && service === key && <span className={styles.privateLabel}>Privado</span>}
        </button>
      ))}
    </div>
    <BookingRouteFieldsContext.Provider value={{ fields, airportField, pending, swap, restoreSharedAirportRoute, onSpecialRoute, specialPlaceOptions }}>
      {children}
    </BookingRouteFieldsContext.Provider>
  </>;
}
