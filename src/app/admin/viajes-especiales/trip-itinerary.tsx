import { airport as chapelco, isChapelcoAirport } from "../reservas/nueva/creator-places";
import { TemporalField } from "@/components/temporal/temporal-field";
import { BookingRouteFieldsContext } from "@/components/booking-route-panel";
import { useContext, useRef, useState, type ReactNode } from "react";
import { RouteSwapButton } from "@/components/route-swap-button";
import { InlinePlacePicker } from "@/components/place-picker";
import type { PlaceSearchOption } from "@/components/place-search-input";
import { suggestMunicipalLodgings } from "@/lib/airport/lodging-catalogue";
import { suggestRouteMapPlaces } from "@/lib/operations/route-map-places";
import { appendLeg, departureDay, lastDay, linkLegs, tripEnd } from "@/lib/special-trips/itinerary";
import { MAX_PUBLIC_TRIP_POINTS, MAX_TRAMOS_WEB, MAX_TRIP_POINTS, pointsForLeg, timezones, type Leg, type TripPoint } from "@/lib/special-trips/data";
import { IconoAvion, IconoPin } from "@/components/route-place-icons";
import "@/components/private-trip-search.css";
import styles from "./trip-form.module.css";

type Props = {
  schedule?: (index: number, remove: () => void) => ReactNode;
  isNew: boolean;
  legs: Leg[];
  setLegs: (legs: Leg[]) => void;
  serviceDate: string;
  endDate: string;
  setServiceDate: (date: string) => void;
  setEndDate: (date: string) => void;
  currency: string;
  kilometraje?: ReactNode;
  showDescriptions: boolean;
  /**
   * Pedido de viaje especial desde la web (`/reservar`): el mismo recuadro del panel, pero el buscador de
   * lugares usa el catálogo público y no se muestran importes ni las
   * opciones de recorridos, zonas horarias y paquete.
   */
  publico?: boolean;
};

/** Lugares de la zona y alojamientos que la app ya conoce: no consultan ningún servicio externo. */
function referenciasLocales(term: string): PlaceSearchOption[] {
  const texto = term.trim();
  if (texto.length < 3) return [];
  return [
    ...suggestRouteMapPlaces(texto).slice(0, 4).map((place) => ({ label: place.name, point: place.coords, source: "reference" as const, approximate: true })),
    ...suggestMunicipalLodgings(texto)
  ];
}

// En aeropuerto la primera fila la dibuja el selector de vuelos y aporta la base.
export function useItineraryRows({ legs, serviceDate, setServiceDate, commit, isNew = true, publico = false, schedule, airport = false, maxDate }: {
  legs: Leg[]; serviceDate: string; setServiceDate?: Props["setServiceDate"]; commit: (legs: Leg[]) => void; isNew?: boolean; publico?: boolean;
  schedule?: Props["schedule"]; airport?: boolean; maxDate?: string;
}) {
  const creator = useContext(BookingRouteFieldsContext);
  const [activePlace, setActivePlace] = useState<string | null>(null);

  const originalMode = useRef<Leg["originMode"]>(undefined);
  function mapPanel(key: string, mode?: Leg["originMode"]) {
    return { open: activePlace === key, onOpenChange: (open: boolean) => {
      if (open) originalMode.current = mode;
      setActivePlace(open ? key : null);
    } };
  }

  const first = legs[0];
  const hasReturn = legs.at(-1)?.legKind === "return";
  const [keys, setKeys] = useState(() => legs.map((_, i) => i));
  const nextKey = useRef(legs.length);
  function changeLeg(index: number, changes: Partial<Leg>) {
    commit(legs.map((leg, i) => i === index ? { ...leg, ...changes } : leg));
  }

  function add(kind: "transfer" | "return") {
    setActivePlace(null);
    const index = legs.length - Number(hasReturn);
    setKeys([...keys.slice(0, index), nextKey.current++, ...keys.slice(index)]);
    commit(appendLeg(legs, kind));
  }

  function removeLeg(index: number) {
    setActivePlace(null);
    setKeys(keys.filter((_, i) => i !== index));
    commit(legs.filter((_, i) => i !== index));
  }

  function place(index: number, field: "origin" | "destination") {
    const leg = legs[index];
    const from = field === "origin";
    const pin = from ? "originPoint" : "destinationPoint";
    const endpoint = from ? "origen" : "destino";
    const description = index ? `${endpoint} del recorrido ${index + 1}` : endpoint;
    return <InlinePlacePicker {...mapPanel(`leg-${index}-${field}`, leg.originMode)} label={from ? "Desde" : airport ? "Hacia" : "Hasta"}
      airportLabel={schedule && isChapelcoAirport(leg[field]) ? chapelco.name : undefined}
      value={leg[field]} point={leg[pin]} className="trip-search-field trip-search-place" required={isNew || Boolean(leg.legKind)}
      locationLabel={`del ${description}`} mapActionLabel={`Ubicar el ${description} en el mapa`}
      scope={publico ? "shared" : "private"} maxLength={publico ? 300 : 500}
      routeOptions={publico ? referenciasLocales(leg[field]) : isNew ? creator?.specialPlaceOptions(field, leg[field],
        from ? leg.destination : leg.origin, serviceDate, !airport && !schedule && legs.length === 1 && !pointsForLeg(first).length) : undefined}
      placeholder={from ? "Buscar origen" : "Buscar destino"}
      onCancel={from && index > 0 ? (origin, originPoint) =>
        changeLeg(index, { origin, originPoint, originMode: originalMode.current }) : undefined}
      onChange={(name, point) => {
        if (isNew && !airport && isChapelcoAirport(name)) setActivePlace(null);
        changeLeg(index, { [field]: name, [pin]: point, ...(from && index > 0 && { originMode: "manual" }) });
      }} />;
  }

  const rows = legs.map((leg, index) => {
    if (airport && index === 0) return null;
    const outing = leg.legKind === "outing";
    const back = leg.legKind === "return";
    const legacy = !isNew && !leg.legKind;
    const previousDay = index ? legs[index - 1].arrival.slice(0, 10) || departureDay(legs[index - 1]) || serviceDate : "";
    const change = (patch: Partial<Leg>) => changeLeg(index, patch);
    const stops = pointsForLeg(leg).length;
    const stage = !index ? "Ida" : back ? "Vuelta" : `Parada ${index}`;
    return <div className={`private-trip-row ${styles.itineraryBar}`} role="group" aria-label={`Tramo ${index + 1}`} key={keys[index]}>
      {place(index, "origin")}
      {legs.length === 1 && <RouteSwapButton disabled={!first.origin && !first.destination}
        onClick={() => {
          setActivePlace(null);
          change({ origin: first.destination, originPoint: first.destinationPoint,
            destination: first.origin, destinationPoint: first.originPoint });
        }} />}
      {back ? <div className={`trip-search-field ${styles.backTo}`} data-trip-place-control>
        <span className="trip-search-label">Hasta</span>
        <span className="trip-search-chip">{schedule && isChapelcoAirport(first.origin)
          ? <><IconoAvion /><span>{chapelco.name}</span></> : <><IconoPin /><span>{first.origin || "Por definir"}</span></>}</span>
        <small>Origen de la ida</small>
      </div> : place(index, "destination")}
      {schedule?.(index, () => removeLeg(index)) ?? <div className="trip-search-leg-slot">
        <div className={`trip-search-field trip-search-leg ${styles.schedule}`} onFocusCapture={() => setActivePlace(null)}
          data-listo={Boolean(departureDay(leg)) || undefined} data-con-cruz={index > 0 || undefined}>
          <div className={styles.scheduleTitle}>
            <span className="trip-search-label">{stage} · Salida</span>
            {index > 0 && !back && <label className={styles.paseo} title={stops ? "Los paseos admiten un único destino" : "Incluye el regreso al origen de este tramo"}>
              <input type="checkbox" checked={outing} disabled={Boolean(stops)}
                onChange={event => change({ legKind: event.target.checked ? "outing" : "transfer" })} />
              Paseo
            </label>}
          </div>
          {index === 0 && !legacy ? <>
            <TemporalField kind="datetime-local" aria-label="Salida" required initialDate={serviceDate}
              onPartialDateChange={setServiceDate} value={leg.departure} onValueChange={departure => change({ departure })} />
            <input type="hidden" name="serviceDate" value={serviceDate} />
          </> : index === 0 ? <div className={styles.legacySchedule}>
            <TemporalField label="Fecha de inicio" kind="date" name="serviceDate" required value={serviceDate} onValueChange={setServiceDate} />
            <TemporalField label="Salida" kind="datetime-local" value={leg.departure} onValueChange={departure => change({ departure })} />
          </div> : <LegSchedule leg={leg} min={previousDay} max={maxDate} legacy={legacy} change={change} />}
        </div>
        {index > 0 && <button type="button" className="trip-search-remove" aria-label={`Quitar tramo ${index + 1}`}
          onClick={() => removeLeg(index)}>✕</button>}
      </div>}
      {index > 0 && (outing || leg.originMode === "manual") && <div className={styles.legNotes}>
        {outing && <span>↩ Regresa a {leg.origin || "su origen"}</span>}
        {leg.originMode === "manual" && <button type="button" className={styles.restore}
          onClick={() => { setActivePlace(null); change({ originMode: "auto" }); }}>Usar origen automático</button>}
      </div>}
    </div>;
  });
  return { rows, add, changeLeg, keys, mapPanel, setActivePlace, hasReturn };
}

export function TripItinerary({ schedule, isNew, legs, setLegs, serviceDate, endDate, setServiceDate, setEndDate, currency, kilometraje, showDescriptions, publico = false }: Props) {
  const limit = publico ? MAX_TRAMOS_WEB : 200;
  const hasPoints = legs.some(leg => pointsForLeg(leg).length);
  const minimumEnd = legs.at(-1)?.legKind ? lastDay(legs) || serviceDate : serviceDate;

  function commit(next: Leg[]) {
    const start = isNew || next[0].legKind ? departureDay(next[0]) || serviceDate : serviceDate;
    if (start !== serviceDate) setServiceDate(start);
    const oldLastDay = lastDay(legs);
    const extension = endDate > oldLastDay ? endDate : "";
    if ((isNew || next.at(-1)?.legKind || next.length !== legs.length) &&
        (lastDay(next) !== oldLastDay || start !== serviceDate)) {
      setEndDate(tripEnd(next, start, extension));
    }
    setLegs(linkLegs(next));
  }

  const { rows, add, changeLeg, keys, mapPanel, setActivePlace, hasReturn } =
    useItineraryRows({ legs, serviceDate, setServiceDate, commit, isNew, publico, schedule });

  return (
    <section className={`trip-search ${styles.itinerary}`} aria-label="Fechas e itinerario">
      <div className="trip-search-bar private-trip-bar">
        {rows}
        {kilometraje}
        <div className="private-trip-tools">
          {schedule ? <strong>Traslado privado de aeropuerto · Nave exclusiva</strong> : <TemporalField className={styles.endDate} label="Fecha de fin" kind="date" name="endDate" aria-label="Fecha de fin"
            min={minimumEnd || undefined} initialDate={minimumEnd} value={endDate}
            onValueChange={date => setEndDate(date || tripEnd(legs, serviceDate, ""))} />}
          <div className="private-trip-actions">
            <button type="button" className="trip-search-add-return" disabled={legs.length >= limit}
              onClick={() => add("transfer")}><span aria-hidden="true">＋</span> Agregar parada</button>
            {!hasReturn && <button type="button" className="trip-search-add-return" disabled={legs.length >= limit}
              onClick={() => add("return")}><span aria-hidden="true">+</span> Agregar vuelta</button>}
          </div>
        </div>
        {legs.length >= limit && <small>Podés cargar hasta {limit} tramos.</small>}
      </div>
      {showDescriptions ? (
        <section className={`plain-card admin-section ${styles.section}`} aria-labelledby="trip-original-itinerary">
          <h2 id="trip-original-itinerary">Itinerario registrado</h2>
          <p className={`muted ${styles.pointHint}`}>Este viaje tiene recorridos guardados como texto. Si el texto indica origen y destino, podés completarlos en «Desde» y «Hasta».</p>
          <div className="admin-form-grid">
            {legs.map((leg, index) => (
              <label className="span-2" key={index}>
                {legs.length > 1 ? `Descripción del recorrido ${index + 1}` : "Descripción del recorrido"}
                <textarea rows={3} maxLength={4000} value={leg.description} onChange={(event) => changeLeg(index, { description: event.target.value })} />
              </label>
            ))}
          </div>
        </section>
      ) : null}

      {(!schedule || hasPoints) && <div className={`plain-card admin-section ${styles.section}`}>
        <details className={styles.legDetails}>
          <summary>Recorridos, horarios y otras opciones</summary>
          {legs.map((leg, index) => {
            const change = (patch: Partial<Leg>) => changeLeg(index, patch);
            return <fieldset key={keys[index]} className="admin-form-grid">
              <legend>Tramo {index + 1} · {leg.origin} → {leg.destination}</legend>
              <TemporalField label={leg.legKind === "outing" ? "Regreso estimado (opcional)" : publico ? "Llegada estimada (opcional)" : "Llegada"}
                kind="datetime-local" initialDate={departureDay(leg)} value={leg.arrival} onValueChange={arrival => change({ arrival })} />
              <label>País<select value={leg.country} onChange={(event) => change({ country: event.target.value as Leg["country"] })}>
                <option value="AR">Argentina</option><option value="CL">Chile</option><option value="AR_CL">Argentina y Chile</option>
              </select></label>
              {!publico && <>
                <label>Zona horaria de salida<select value={leg.zone} onChange={(event) => change({ zone: event.target.value as Leg["zone"] })}>{timezones.map((zone) => <option key={zone}>{zone}</option>)}</select></label>
                <label>Zona horaria de llegada<select value={leg.arrivalZone ?? ""} onChange={(event) => change({ arrivalZone: (event.target.value || undefined) as Leg["arrivalZone"] })}>
                  <option value="">La misma que la salida</option>{timezones.map((zone) => <option key={zone}>{zone}</option>)}
                </select></label>
                <label className={styles.checkbox}><input type="checkbox" checked={leg.included} onChange={(event) => change({ included: event.target.checked })} /> Incluido en el paquete</label>
                {!showDescriptions ? <label className="span-2">Descripción<textarea maxLength={4000} value={leg.description} onChange={(event) => change({ description: event.target.value })} /></label> : null}
              </>}
            </fieldset>;
          })}
        </details>
        {legs.some(leg => leg.legKind !== "outing") && <details className={styles.legDetails} open={hasPoints || undefined}>
          <summary>Puntos intermedios de los traslados</summary>
          <p className={styles.pointHint}>Para recoger pasajeros o pasar por otro lugar en el camino, sin cambiar de base.
            {!publico && " El importe de cada punto es informativo."}</p>
          {legs.map((leg, legIndex) => {
            const points = pointsForLeg(leg);
            if (leg.legKind === "outing") return null;
            const savePoints = (next: TripPoint[]) => changeLeg(legIndex, { points: next, stops: "" });
            return <div key={keys[legIndex]} className={styles.pointGroup}>
              {legs.length > 1 ? <h3>{[leg.origin, leg.destination].filter(Boolean).join(" → ") || `Recorrido ${legIndex + 1}`}</h3> : null}
              {points.map((point, index) => {
                const change = (patch: Partial<TripPoint>) => savePoints(points.map((item, i) => i === index ? { ...item, ...patch } : item));
                return <div className={`admin-form-grid ${styles.pointRow}`} key={index} role="group" aria-label={`Punto ${index + 1}`}>
                  <InlinePlacePicker {...mapPanel(`stop-${legIndex}-${index}`)} label="Lugar" required value={point.name} point={point.point}
                    scope={publico ? "shared" : "private"} routeOptions={publico ? referenciasLocales(point.name) : undefined}
                    locationLabel={`de la parada ${index + 1} del recorrido ${legIndex + 1}`}
                    mapActionLabel={`Ubicar la parada ${index + 1} del recorrido ${legIndex + 1} en el mapa`}
                    onChange={(name, location) => change({ name, point: location })} />
                  <TemporalField label="Fecha (opcional)" kind="date" value={point.date} onValueChange={next => change({ date: next })} />
                  {!publico && <label>Importe opcional ({currency})<input inputMode="decimal" value={point.amount} onChange={(event) => change({ amount: event.target.value })} /></label>}
                  <button className="ghost-button" type="button" aria-label={`Quitar punto ${index + 1}`} onClick={() => { setActivePlace(null); savePoints(points.filter((_, i) => i !== index)); }}>Quitar</button>
                </div>;
              })}
              <button className={`trip-search-field trip-search-add ${styles.addPoint}`} type="button" disabled={points.length >= (publico ? MAX_PUBLIC_TRIP_POINTS : MAX_TRIP_POINTS)}
                onClick={() => savePoints([...points, { name: "", date: "", amount: "", point: null }])}>
                <span className="trip-search-value"><span className="trip-search-add-icon" aria-hidden="true">+</span>Agregar punto intermedio</span>
              </button>
            </div>;
          })}
        </details>}
      </div>}
    </section>
  );
}

// Conservar la hora mientras se vuelve a escribir la fecha, sin inventar medianoche.
function LegSchedule({ leg, min, max, legacy, change }: {
  leg: Leg; min: string; max?: string; legacy: boolean; change: (patch: Partial<Leg>) => void;
}) {
  const [time, setTime] = useState(leg.departure.slice(11));
  const day = departureDay(leg);
  function update(date: string, hour: string) {
    change({ departure: date && hour ? `${date}T${hour}` : "", departureDate: date && !hour ? date : undefined });
  }
  return <div className={styles.dateTime}>
    <TemporalField kind="date" aria-label="Fecha" required={!legacy} min={legacy ? undefined : min || undefined} max={max}
      initialDate={min} value={day} onValueChange={date => update(date, time)} />
    <TemporalField kind="time" aria-label="Hora (opcional)" placeholder="Hora opc." value={time} disabled={!day}
      onValueChange={hour => { setTime(hour); update(day, hour); }} />
  </div>;
}
