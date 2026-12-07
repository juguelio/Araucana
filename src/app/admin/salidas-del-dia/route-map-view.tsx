"use client";

import { TemporalField } from "@/components/temporal/temporal-field";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { loadMapWindow } from "./load-map-window";
import { localDateKey, type BoardArea } from "@/lib/operations/day-board";
import { mapPinKey } from "@/lib/operations/route-map-places";
import {
  onwardOptions, projectRouteMap, type MapData, type MapMovement, type MapPlace,
  type MapSnapshot, type VehiclePosition
} from "@/lib/operations/route-map";
import { MapDepartures, type CrewOptions } from "./map-departures";
import { RouteMapCanvas } from "./route-map-canvas";
import "./route-map-view.css";

const DAY = 86_400_000;
const MINUTE = 60_000;
const SCALE_HOURS = ["00", "06", "12", "18"];
const ZONE = "America/Argentina/Salta";
const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-AR", { timeZone: ZONE, ...options });
const dateLabel = fmt({ weekday: "long", day: "numeric", month: "long" });
const shortDate = fmt({ day: "numeric", month: "short" });
const eventDate = fmt({ weekday: "short", day: "numeric", month: "short" });
const weekday = fmt({ weekday: "short" });
const dayNumber = fmt({ day: "numeric" });
const clock = fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const AREAS: Record<BoardArea, string> = {
  RUTA: "Rutas", AEROPUERTO: "Aeropuerto", CHAPELCO: "Chapelco", ESPECIAL: "Viajes especiales"
};

function dateKeyOf(at: number) {
  return localDateKey(new Date(at));
}

function localInstant(day: string, time: string) {
  return Date.parse(`${day}T${time}:00-03:00`);
}

function timestamp(at: number) {
  return `${eventDate.format(at)} · ${clock.format(at)}`;
}

function movementTime(at: number | null, day: string) {
  return at === null ? `${shortDate.format(localInstant(day, "12:00"))} · sin hora` : timestamp(at);
}

type TimelineEvent = { at: number; label: string };

function eventsInWindow(movements: MapMovement[], from: number, until: number) {
  const events: TimelineEvent[] = [];
  function add(at: number | null, label: string) {
    if (at !== null && at >= from && at < until) events.push({ at, label });
  }
  for (const movement of movements) {
    add(movement.start, `Sale · ${movement.title}`);
    for (const stop of movement.stops) {
      if (stop.at !== movement.start && stop.at !== movement.end) add(stop.at, `Parada · ${stop.place.name}`);
    }
    add(movement.end, `Llega · ${movement.to ? movement.to.name + " · " : ""}${movement.title}`);
  }
  return events.sort((a, b) => a.at - b.at || a.label.localeCompare(b.label, "es"));
}

function touchesPlace(movement: MapMovement, key: string) {
  return movement.from?.key === key || movement.to?.key === key || movement.stops.some(({ place }) => place.key === key);
}

function inDay(movement: MapMovement, day: string) {
  return movement.firstDay <= day && day <= movement.lastDay;
}

function positionLabel(position: VehiclePosition) {
  if (position.uncertain) return "Ubicación por revisar";
  if (position.moving) return `En viaje a ${position.moving.to?.name ?? "destino por precisar"}`;
  return position.place?.name ?? "Sin ubicación prevista";
}

function ServiceLine({ movement, note }: { movement: MapMovement; note?: string }) {
  return (
    <li className="rt-service">
      <Link href={movement.href} prefetch={false}>{movement.title}</Link>
      <span>{movement.from?.name ?? "Origen por precisar"} → {movement.to?.name ?? "Destino por precisar"}</span>
      <small>Sale {movementTime(movement.start, movement.firstDay)} · Llega {movementTime(movement.end, movement.lastDay)}</small>
      <small className="rt-flags">
        {movement.estimated && <span>Horario estimado</span>}
        {movement.noPassengers && <span>Sin reservas</span>}
        {note && <span>{note}</span>}
      </small>
    </li>
  );
}

function PanelServices({ title, movements, empty, now, open = false }: {
  title: string; movements: MapMovement[]; empty: string; now: number; open?: boolean;
}) {
  return (
    <details className="rt-panel-list" open={open}>
      <summary>{title} <span>{movements.length}</span></summary>
      {movements.length ? <ul className="rt-service-list">{movements.map((movement) => <ServiceLine key={movement.id} movement={movement}
        note={movement.vehicles.map((v) => v.label).join(", ") || (movement.partiallyAssigned ? "Asignación parcial · revisar relevo" : movement.start !== null && movement.start <= now ? "Sin nave · revisar asignación" : "Sin nave asignada")} />)}</ul>
        : <p className="rt-empty">{empty}</p>}
    </details>
  );
}

function VehicleDetails({ position, snapshot, at, data }: { position: VehiclePosition; snapshot: MapSnapshot; at: number; data: MapData }) {
  const next = position.next;
  const options = onwardOptions(position, snapshot, at);
  const arrival = position.arrival;
  const arrivalDuty = arrival?.end == null ? null : data.duties.find((d) => d.vehicle.id === position.vehicle.id &&
    d.serviceKey === arrival.serviceKey && d.start <= arrival.end! && d.end >= arrival.end!);
  return (
    <div className="rt-vehicle-detail">
      <h4>{position.vehicle.label}</h4>
      <p>{positionLabel(position)}</p>
      {position.moving && <p><Link href={position.moving.href}>{position.moving.title}</Link> · Llega {movementTime(position.moving.end, position.moving.lastDay)}</p>}
      {!position.moving && position.arrival && <p>Llegada desde {position.arrival.from?.name ?? "origen por precisar"} · {movementTime(position.arrival.end, position.arrival.lastDay)}<br /><Link href={position.arrival.href}>{position.arrival.title}</Link></p>}
      {position.busyUntil !== null && position.busyUntil > at
        ? <p>Comprometida hasta {timestamp(position.busyUntil)}</p>
        : arrivalDuty && <p>Fin del turno de ese recorrido · {timestamp(arrivalDuty.end)}</p>}
      {next ? (
        <p>Próximo compromiso · <Link href={next.href}>{next.title}</Link><br />{timestamp(next.start)}{next.origin ? ` desde ${next.origin.name}` : ""}</p>
      ) : <p>Sin próximo compromiso cargado.</p>}
      {position.place && !position.moving && !position.uncertain && <>
        <h5>Salidas por cubrir desde {position.place?.name}</h5>
        {options.length ? <ul className="rt-service-list">
          {options.map(({ movement, reviewTransfer }) => <ServiceLine key={movement.id} movement={movement} note={reviewTransfer ? "Revisar traslado al próximo compromiso" : undefined} />)}
        </ul> : <p className="rt-empty">Sin salidas por cubrir que encajen en este intervalo.</p>}
      </>}
    </div>
  );
}

type Props = { crew: CrewOptions; data: MapData; dateKey: string; now: number; initialTime?: string };

type MapWeek = Awaited<ReturnType<typeof loadMapWindow>>;

function MapWithDepartures({ departures, crew, ...map }: React.ComponentProps<typeof RouteMapCanvas> & {
  departures: MapMovement[]; crew: CrewOptions;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const highlighted = departures.find(movement => movement.id === (hovered ?? focused));
  return <div className="rt-layout">
    <div className="rt-map-region"><RouteMapCanvas {...map} highlighted={highlighted} /></div>
    <MapDepartures key={dateKeyOf(map.at)} movements={departures} options={crew} hour={clock.format(map.at)}
      highlightedId={highlighted?.id} onHover={setHovered} onKeyboardFocus={setFocused} />
  </div>;
}

export function RouteMapView({ crew: baseCrew, data: baseData, dateKey, now, initialTime }: Props) {
  const router = useRouter();
  const initial = localInstant(dateKey, initialTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(initialTime) ? initialTime : dateKey === dateKeyOf(now) ? clock.format(now) : "23:59");
  const source = `${baseData.from}|${dateKey}|${initialTime ?? ""}`;
  const [cursor, setCursor] = useState({ source, at: initial });
  if (cursor.source !== source) setCursor({ source, at: initial });
  const at = cursor.source === source ? cursor.at : initial;
  const day = dateKeyOf(at);

  const [timeline, setTimeline] = useState<{ base: MapData; extra: MapWeek[]; status: "idle" | "loading" | "error" }>({ base: baseData, extra: [], status: "idle" });
  if (timeline.base !== baseData) setTimeline({ base: baseData, extra: [], status: "idle" });
  const weeks = useMemo(() => [baseData, ...timeline.extra.map(w => w.data)], [baseData, timeline.extra]);
  const first = baseData.from;
  const until = weeks[weeks.length - 1].until;
  const selectedWeek = timeline.extra.find(w => w.data.from <= at && at < w.data.until);
  const data = selectedWeek?.data ?? baseData;
  const crew = selectedWeek ? { ...baseCrew, firstDay: selectedWeek.firstDay, lastDay: selectedWeek.lastDay, occupations: selectedWeek.occupations } : baseCrew;
  const rail = useRef<HTMLDivElement>(null);
  const lastPosition = useRef<{ first: number; at: number } | null>(null);
  const loading = useRef<{ base: MapData; until: number } | null>(null);
  const queued = useRef<{ base: MapData; at: number } | null>(null);
  const [area, setArea] = useState<BoardArea | "">("");
  const [selectedPlace, setSelectedPlace] = useState<MapPlace | null>(null);
  const [selectedVehicle, setSelectedVehicle] = useState("");

  const snapshot = useMemo(() => projectRouteMap(data, at), [data, at]);
  const filtered = useMemo(() => data.movements.filter((movement) => !area || movement.area === area), [data.movements, area]);
  const events = useMemo(() => weeks.flatMap(w => eventsInWindow(area ? w.movements.filter(m => m.area === area) : w.movements, w.from, w.until)), [weeks, area]);
  const eventTimes = useMemo(() => [...new Set(events.map((event) => event.at))], [events]);
  const weekDays = useMemo(() => Array.from({ length: Math.round((until - first) / DAY) }, (_, i) => first + i * DAY), [first, until]);
  const dayEvents = events.filter((event) => dateKeyOf(event.at) === day);
  const prev = eventTimes.find((time, index) => time < at && (index === eventTimes.length - 1 || eventTimes[index + 1] >= at));
  const next = eventTimes.find((time) => time > at);

  const dayMovements = filtered.filter((movement) => inDay(movement, day));
  const matchesArea = (movement: MapMovement) => !area || movement.area === area;
  const positions = snapshot.positions.filter((p) => !area || [p.moving, p.arrival].some((m) => m?.area === area));
  const moving = snapshot.moving.filter(matchesArea);
  const unidentified = snapshot.unassigned.filter((m) => matchesArea(m) && m.firstDay <= day);
  const incomplete = snapshot.incomplete.filter(matchesArea);
  const visible = new Map<string, MapMovement>();
  for (const movement of [...dayMovements, ...moving, ...unidentified]) visible.set(movement.id, movement);
  const present = new Map<string, number>();
  for (const p of positions) {
    if (p.moving || p.uncertain || !p.place) continue;
    const pinKey = mapPinKey(p.place);
    present.set(pinKey, (present.get(pinKey) ?? 0) + 1);
    if (p.arrival) visible.set(p.arrival.id, p.arrival);
  }
  const places = new Map<string, MapPlace>();
  // La localidad seleccionada sigue siendo consultable aunque quede vacía al pasar de semana.
  if (selectedPlace) places.set(selectedPlace.key, selectedPlace);
  const horizon = dateKeyOf(data.until - 1);
  const upcomingDays = filtered.filter((m) => m.lastDay >= day && m.firstDay <= horizon);
  for (const movement of [...visible.values(), ...incomplete, ...upcomingDays]) {
    for (const place of [movement.from, movement.to, ...movement.stops.map((s) => s.place)]) {
      if (place) places.set(place.key, place);
    }
  }
  for (const p of positions) if (p.place) places.set(p.place.key, p.place);
  const placeList = [...places.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
  const key = selectedPlace?.key;
  const local = (movement: MapMovement) => !key || touchesPlace(movement, key);
  const localPositions = positions.filter((p) => !key || p.place?.key === key || (p.moving && local(p.moving)) || (p.uncertain && p.arrival?.to?.key === key));
  const identified = localPositions.filter((p) => !p.moving && !p.uncertain && p.place);
  const uncertain = localPositions.filter((p) => p.uncertain);
  const vehicle = localPositions.find((p) => p.vehicle.id === selectedVehicle);
  const departures = useMemo(() => filtered.filter(m => m.firstDay === day)
    .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || a.title.localeCompare(b.title, "es")), [filtered, day]);
  const localUnassigned = unidentified.filter((m) => !key || m.to?.key === key);
  const arrivals = upcomingDays.filter((m) => (!key || m.to?.key === key) && (m.end === null || m.end > at))
    .sort((a, b) => a.lastDay.localeCompare(b.lastDay) || (a.end ?? Infinity) - (b.end ?? Infinity));
  const departuresToCover = upcomingDays.filter((m) => !m.vehicles.length && (!key || m.from?.key === key) &&
    (m.start === null ? m.firstDay >= day : m.start >= at))
    .sort((a, b) => a.firstDay.localeCompare(b.firstDay) || (a.start ?? Infinity) - (b.start ?? Infinity));
  const localIncomplete = incomplete.filter(local);

  function focusOn(placeKey: string) {
    setSelectedPlace(places.get(placeKey) ?? null);
    setSelectedVehicle("");
  }

  function updateUrl(value: number, navigate: boolean) {
    const params = new URLSearchParams(window.location.search);
    if (dateKeyOf(value) !== (params.get("date") ?? dateKey)) {
      params.delete("page");
      params.delete("ppage");
      params.delete("salida");
    }
    params.set("vista", "mapa");
    params.set("date", dateKeyOf(value));
    params.set("hora", clock.format(value));
    const href = `/admin/salidas-del-dia?${params.toString()}`;
    if (navigate) router.push(href, { scroll: false });
    else window.history.replaceState(null, "", href);
  }

  async function loadMore() {
    if (loading.current?.base === baseData && loading.current.until === until) return;
    const request = { base: baseData, until };
    loading.current = request;
    setTimeline(t => ({ ...t, status: "loading" }));
    try {
      const week = await loadMapWindow(dateKeyOf(until + 3 * DAY));
      if (week.data.from !== until) throw new Error("El período no es contiguo.");
      setTimeline(t => t.base !== baseData || (t.extra.at(-1)?.data.until ?? baseData.until) !== until ? t :
        { ...t, extra: [...t.extra, week], status: "idle" });
    } catch {
      setTimeline(t => t.base === baseData ? { ...t, status: "error" } : t);
    } finally {
      if (loading.current === request) loading.current = null;
    }
  }

  function goTo(value: number, commit = true) {
    if (!Number.isFinite(value)) return;
    queued.current = null;
    if (value < first || value >= until) {
      updateUrl(value, true);
      return;
    }
    setCursor({ source, at: value });
    if (commit || dateKeyOf(value) !== day) updateUrl(value, false);
    if (value >= until - DAY && timeline.status === "idle") void loadMore();
  }

  // Una rueda puede cruzar el límite antes de que termine la consulta. Conservamos
  // el destino del gesto salvo que el usuario elija otro momento mientras carga.
  useLayoutEffect(() => {
    const target = queued.current;
    if (target?.base === baseData && target.at < until) {
      queued.current = null;
      setCursor({ source, at: target.at });
      updateUrl(target.at, false);
    }
  }, [baseData, until, source]);

  useLayoutEffect(() => {
    const node = rail.current;
    if (!node || (lastPosition.current?.first === first && lastPosition.current.at === at)) return;
    lastPosition.current = { first, at };
    const x = (at - first) / (until - first) * node.scrollWidth;
    const margin = Math.min(42, node.clientWidth / 6);
    if (x < node.scrollLeft + margin) node.scrollLeft = Math.max(0, x - margin);
    else if (x > node.scrollLeft + node.clientWidth - margin) node.scrollLeft = x - node.clientWidth + margin;
  }, [at, first, until]);

  const scrub = useEffectEvent((pixels: number) => {
    const node = rail.current;
    if (!node || !pixels) return;
    const delta = Math.round(pixels * (until - first) / node.scrollWidth / MINUTE);
    const previous = queued.current?.base === baseData ? queued.current.at : at;
    const target = Math.max(first, previous + (delta || Math.sign(pixels)) * MINUTE);
    if (target >= until) {
      goTo(until - MINUTE, false);
      queued.current = { base: baseData, at: Math.min(target, until + 7 * DAY - MINUTE) };
    } else {
      goTo(target, false);
    }
  });
  const commitWheel = useEffectEvent(() => updateUrl(at, false));

  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    let pixels = 0;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout>;
    function wheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey) return;
      const horizontal = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (!horizontal || (!event.shiftKey && Math.abs(event.deltaY) > Math.abs(horizontal))) return;
      event.preventDefault();
      pixels += horizontal * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? node!.clientWidth : 1);
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; scrub(pixels); pixels = 0; });
      clearTimeout(timer);
      timer = setTimeout(commitWheel, 180);
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      node.removeEventListener("wheel", wheel);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [source]);

  return (
    <section className="rt-view" aria-label="Mapa de recorridos">
      <div className="rt-timeline">
        <div className="rt-timeline-head">
          <div>
            <h2><span>{dateLabel.format(at)}</span> <time dateTime={new Date(at).toISOString()}>{clock.format(at)}</time></h2>
            <p>Ubicación prevista según los recorridos cargados.</p>
          </div>
          <div className="rt-quick">
            <button type="button" onClick={() => goTo(Date.now())}>Ahora</button>
            <button type="button" onClick={() => goTo(localInstant(day, "23:59"))}>Cierre del día</button>
          </div>
        </div>
        <div className="rt-week-head">
          <div className="rt-week-nav">
            <button type="button" aria-label="Semana anterior" onClick={() => goTo(at - 7 * DAY)}>‹</button>
            <strong>{shortDate.format(first)} – {shortDate.format(until - MINUTE)}</strong>
            <button type="button" aria-label="Semana siguiente" onClick={() => goTo(at + 7 * DAY)}>›</button>
          </div>
          <div className="rt-inputs">
            <TemporalField label={<span>Ir a fecha</span>} className="rt-date" kind="date" value={day} onValueChange={next => goTo(localInstant(next, clock.format(at)))} />
            <TemporalField label={<span>Hora</span>} className="rt-date" kind="time" value={clock.format(at)} onValueChange={next => goTo(localInstant(day, next))} />
          </div>
        </div>
        <div className="rt-time-scroll" ref={rail} role="region" aria-label="Navegación horizontal por días y horas"
          onScroll={e => {
            const node = e.currentTarget;
            if (timeline.status === "idle" && node.scrollLeft > 0 && node.scrollLeft + node.clientWidth >= node.scrollWidth - 2) void loadMore();
          }}>
          <div className="rt-time-track" style={{ width: `${weekDays.length / 7 * 100}%`, minWidth: weekDays.length * 65 }}>
            <div className="rt-days" aria-label="Días de la semana">
              {weekDays.map((value) => <button type="button" key={value} aria-label={dateLabel.format(value)} aria-pressed={dateKeyOf(value) === day} onClick={() => goTo(localInstant(dateKeyOf(value), clock.format(at)))}>
                <span>{weekday.format(value).replace(".", "")}</span><strong>{dayNumber.format(value)}</strong>
              </button>)}
            </div>
            <div className="rt-slider">
              <input aria-label="Línea de tiempo de recorridos" aria-valuetext={timestamp(at)} type="range" min={first} max={until - MINUTE} step={MINUTE} value={at} onChange={(e) => goTo(Number(e.target.value), false)} onPointerUp={(e) => goTo(Number(e.currentTarget.value))} onKeyUp={(e) => goTo(Number(e.currentTarget.value))} />
              <div className="rt-ticks" aria-hidden="true">{eventTimes.map((value) => <i key={value} style={{ left: `${100 * (value - first) / (until - first)}%` }} />)}</div>
              <div className="rt-hour-scale" aria-hidden="true">
                {weekDays.map((value) => (
                  <div key={value} className="rt-hour-day" data-selected={dateKeyOf(value) === day}>
                    {SCALE_HOURS.map((hour) => (
                      <span key={hour} className="rt-hour">{hour}<span className="rt-hour-minutes">:00</span></span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        {timeline.status === "loading" && <small role="status">Cargando más días…</small>}
        {timeline.status === "error" && <p role="alert">No se pudieron cargar los días siguientes. <button type="button" onClick={loadMore}>Reintentar</button></p>}
        <div className="rt-event-nav">
          <button type="button" disabled={prev === undefined} onClick={() => prev !== undefined && goTo(prev)} aria-label="Evento anterior">‹ <span>Anterior</span></button>
          <select aria-label="Ir a una salida, parada o llegada del día" value="" disabled={!dayEvents.length} onChange={(e) => e.target.value && goTo(Number(e.target.value))}>
            <option value="">{dayEvents.length ? `Salidas, paradas y llegadas del día (${dayEvents.length})` : "Sin eventos con hora este día"}</option>
            {dayEvents.map((event, index) => <option key={index} value={event.at}>{clock.format(event.at)} · {event.label}</option>)}
          </select>
          <button type="button" disabled={next === undefined} onClick={() => next !== undefined && goTo(next)} aria-label="Evento siguiente"><span>Siguiente</span> ›</button>
        </div>
      </div>

      <div className="rt-filters" aria-label="Filtrar área">
        <button type="button" aria-pressed={!area} onClick={() => setArea("")}>Todos</button>
        {(Object.entries(AREAS) as [BoardArea, string][]).map(([id, label]) => <button type="button" key={id} aria-pressed={area === id} onClick={() => setArea(id)}>{label}</button>)}
      </div>
      <MapWithDepartures movements={[...visible.values()]} present={present} at={at} selected={key ?? null}
        onSelect={focusOn} departures={departures} crew={crew} />
      <details className="rt-panel rt-fleet" open={Boolean(key)}>
        <summary>Detalle de la flota</summary>
        <aside aria-label="Detalle de la flota">
          <div className="rt-panel-controls">
            <label>Localidad<select aria-label="Localidad" value={key ?? ""} onChange={(e) => focusOn(e.target.value)}><option value="">Todas las localidades</option>{placeList.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label>
            <label>Nave<select aria-label="Nave" value={vehicle?.vehicle.id ?? ""} onChange={(e) => setSelectedVehicle(e.target.value)}><option value="">Todas las naves</option>{localPositions.map((p) => <option key={p.vehicle.id} value={p.vehicle.id}>{p.vehicle.label} · {positionLabel(p)}</option>)}</select></label>
          </div>
          {vehicle ? <VehicleDetails position={vehicle} snapshot={snapshot} at={at} data={data} /> : <>
            <h3>{selectedPlace?.name ?? "Todas las localidades"}</h3>
            <h4>Naves en destino <span>{identified.length}</span></h4>
            {identified.length ? <ul className="rt-vehicles">{identified.map((p) => <li key={p.vehicle.id}><button type="button" onClick={() => setSelectedVehicle(p.vehicle.id)}>
              <strong>{p.vehicle.label}</strong><span>{p.place?.name}{p.arrival?.end != null ? ` · desde ${timestamp(p.arrival.end)}` : ""}</span>
            </button></li>)}</ul> : <p className="rt-empty">Sin naves identificadas en destino a esta hora.</p>}
            <PanelServices title="Próximas llegadas" movements={arrivals} empty="Sin próximas llegadas en este período." now={now} open={Boolean(key)} />
            <PanelServices title="Salidas por cubrir" movements={departuresToCover} empty="Sin próximas salidas pendientes de asignación." now={now} open={Boolean(key)} />
            <PanelServices title="Llegadas sin nave asignada" movements={localUnassigned} empty="Sin llegadas pendientes de asignación." now={now} open={Boolean(key)} />
            {uncertain.length > 0 && <>
              <h4>Ubicación por revisar <span>{uncertain.length}</span></h4>
              <ul className="rt-vehicles">{uncertain.map((p) => <li key={p.vehicle.id}><button type="button" onClick={() => setSelectedVehicle(p.vehicle.id)}><strong>{p.vehicle.label}</strong><span>Ver compromisos</span></button></li>)}</ul>
            </>}
          </>}
        </aside>
      </details>
      <div className="rt-lists">
        {localIncomplete.length > 0 && <details className="rt-incomplete"><summary>Recorridos con datos pendientes <span>{localIncomplete.length}</span></summary>
          <ul className="rt-service-list">{localIncomplete.map((m) => <ServiceLine key={m.id} movement={m} note={!m.from?.coords || !m.to?.coords ? "Ubicación por completar" : "Horario por completar"} />)}</ul>
        </details>}
      </div>
    </section>
  );
}
