import { TemporalField } from "@/components/temporal/temporal-field";
import { BookingRouteFieldsContext } from "@/components/booking-route-panel";
import { useContext, useState, type ReactNode } from "react";
import { RouteSwapButton } from "@/components/route-swap-button";
import { InlinePlacePicker } from "@/components/place-picker";
import type { PlaceSearchOption } from "@/components/place-search-input";
import { suggestMunicipalLodgings } from "@/lib/airport/lodging-catalogue";
import { suggestRouteMapPlaces } from "@/lib/operations/route-map-places";
import { emptyLeg, MAX_PUBLIC_TRIP_POINTS, MAX_TRAMOS_WEB, MAX_TRIP_POINTS, pointsForLeg, timezones, type Leg, type TripPoint } from "@/lib/special-trips/data";
import styles from "./trip-form.module.css";

type Props = {
  onConfirmRoute?: (leg: Leg) => boolean;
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
   * lugares no usa el geocodificador mundial (es sólo del personal) y no se muestran importes ni las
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

export function TripItinerary({ onConfirmRoute, isNew, legs, setLegs, serviceDate, endDate, setServiceDate, setEndDate, currency, kilometraje, showDescriptions, publico = false }: Props) {
  const creator = useContext(BookingRouteFieldsContext);
  const [activePlace, setActivePlace] = useState<string | null>(null);

  function mapPanel(key: string) {
    return { open: activePlace === key, onOpenChange: (open: boolean) => setActivePlace(open ? key : null) };
  }

  function changeLeg(index: number, changes: Partial<Leg>) {
    setLegs(legs.map((leg, i) => i === index ? { ...leg, ...changes } : leg));
  }

  const first = legs[0];
  const last = legs[legs.length - 1];

  function swapEndpoints() {
    setActivePlace(null);
    setLegs(legs.map((leg, index) => ({
      ...leg,
      ...(index === 0 && { origin: last.destination, originPoint: last.destinationPoint }),
      ...(index === legs.length - 1 && { destination: first.origin, destinationPoint: first.originPoint })
    })));
  }

  function removeLeg(index: number) {
    setActivePlace(null);
    const remaining = legs.filter((_, i) => i !== index);
    if (isNew && index === 0 && remaining[0].departure) setServiceDate(remaining[0].departure.slice(0, 10));
    setLegs(remaining);
  }

  function place(label: string, index: number, field: "origin" | "destination", primary = false) {
    const pin = field === "origin" ? "originPoint" : "destinationPoint";
    const endpoint = field === "origin" ? "origen" : "destino";
    const description = primary ? endpoint : `${endpoint} del recorrido ${index + 1}`;
    return <InlinePlacePicker {...mapPanel(`leg-${index}-${field}`)} label={label} value={legs[index][field]} point={legs[index][pin]}
      className={primary ? "trip-search-field" : undefined} locationLabel={`del ${description}`} mapActionLabel={`Ubicar el ${description} en el mapa`}
      scope={publico ? "shared" : undefined}
      routeOptions={publico ? referenciasLocales(legs[index][field]) : isNew && primary ? creator?.specialPlaceOptions(field, legs[index][field],
        field === "origin" ? last.destination : first.origin, serviceDate, Boolean(onConfirmRoute)) : undefined}
      placeholder={primary ? "Buscá ciudad, dirección o lugar" : undefined}
      onConfirm={primary && onConfirmRoute
        ? (name, point) => onConfirmRoute({ ...legs[0], [field]: name, [pin]: point })
        : undefined}
      onChange={(name, point) => changeLeg(index, { [field]: name, [pin]: point })} />;
  }

  return (
    <section className={styles.itinerary} aria-label="Fechas e itinerario">
      <div className={`trip-search-bar ${styles.itineraryBar}`} data-new={isNew || undefined}>
        {place("Desde", 0, "origin", true)}
        <RouteSwapButton disabled={!first.origin && !last.destination && !first.originPoint && !last.destinationPoint} onClick={swapEndpoints} />
        {place("Hacia", legs.length - 1, "destination", true)}
        {isNew ? <>
          <TemporalField className="trip-search-field" label={<span className="trip-search-label">Salida</span>}
            kind="datetime-local" aria-label="Salida" required initialDate={serviceDate} onPartialDateChange={setServiceDate} value={legs[0].departure}
            onValueChange={next => {
              if (next) setServiceDate(next.slice(0, 10));
              changeLeg(0, { departure: next });
            }} />
          <input type="hidden" name="serviceDate" value={serviceDate} />
        </> : <TemporalField className="trip-search-field" label={<span className="trip-search-label">Fecha de inicio</span>}
          kind="date" name="serviceDate" required value={serviceDate} onValueChange={setServiceDate} />}
        <TemporalField className={`trip-search-field ${endDate ? "" : "trip-search-add"}`}
          label={endDate && <span className="trip-search-label">Fecha de fin</span>} aria-label="Fecha de fin"
          kind="date" name="endDate" min={serviceDate} initialDate={serviceDate} emptyAction="+ Agregar fecha de fin"
          value={endDate} onValueChange={setEndDate} />
        {kilometraje}
      </div>

      {showDescriptions ? (
        <section className={`plain-card admin-section ${styles.section}`} aria-labelledby="trip-original-itinerary">
          <h2 id="trip-original-itinerary">Itinerario registrado</h2>
          <p className={`muted ${styles.pointHint}`}>Este viaje tiene recorridos guardados como texto. Si el texto indica origen y destino, podés completarlos en «Desde» y «Hacia».</p>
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

      {publico ? (
        <div className={`plain-card admin-section ${styles.section}`}>
          <h2>Tramos del viaje</h2>
          <p className={`muted ${styles.pointHint}`}>Si volvés o seguís a otro lugar, agregá un tramo por cada viaje de la combi, con su día y hora.</p>
          {legs.map((leg, index) => {
            const change = (patch: Partial<Leg>) => changeLeg(index, patch);
            return <fieldset key={index} className="admin-form-grid">
              <legend>Tramo {index + 1}{[leg.origin, leg.destination].some(Boolean) ? ` · ${[leg.origin || "…", leg.destination || "…"].join(" → ")}` : ""}</legend>
              {index > 0 ? place("Desde", index, "origin") : null}
              {index < legs.length - 1 ? place("Hacia", index, "destination") : null}
              {index > 0 && <TemporalField label="Salida" kind="datetime-local" required value={leg.departure} min={legs[index - 1].departure || undefined}
                onValueChange={next => change({ departure: next })} />}
              <TemporalField label="Llegada estimada (opcional)" kind="datetime-local" value={leg.arrival} onValueChange={next => change({ arrival: next })} />
              <label>País<select value={leg.country} onChange={(event) => change({ country: event.target.value as Leg["country"] })}>
                <option value="AR">Argentina</option><option value="CL">Chile</option><option value="AR_CL">Argentina y Chile</option>
              </select></label>
              {legs.length > 1 && <button type="button" className={`ghost-button ${styles.quitarTramo}`} onClick={() => removeLeg(index)}>Quitar tramo {index + 1}</button>}
            </fieldset>;
          })}
          <div className={styles.legActions}>
            {legs.length === 1 && <button type="button" className="ghost-button" onClick={() => {
              // La vuelta: del destino al origen de la ida, con el mismo país.
              setLegs([...legs, { ...emptyLeg, origin: first.destination, originPoint: first.destinationPoint,
                destination: first.origin, destinationPoint: first.originPoint, country: first.country }]);
            }}>+ Agregar la vuelta</button>}
            <button type="button" className="ghost-button" disabled={legs.length >= MAX_TRAMOS_WEB} onClick={() => {
              setLegs([...legs, { ...emptyLeg, origin: last.destination, originPoint: last.destinationPoint, country: last.country }]);
            }}>+ Agregar otro tramo</button>
          </div>
        </div>
      ) : null}

      <div className={`plain-card admin-section ${styles.section}`}>
        <h2>Puntos intermedios</h2>
        <p className={`muted ${styles.pointHint}`}>{publico ? "Si el viaje pasa por otro lugar (buscar a alguien, una parada), agregalo acá."
          : "El importe de cada punto es informativo. El total del viaje se carga en «Precio y cobros»."}</p>
        {legs.map((leg, legIndex) => {
          const points = pointsForLeg(leg);
          const savePoints = (next: TripPoint[]) => changeLeg(legIndex, { points: next, stops: "" });
          return <div key={legIndex} className={styles.pointGroup}>
            {legs.length > 1 ? <h3>{[leg.origin, leg.destination].filter(Boolean).join(" → ") || `Recorrido ${legIndex + 1}`}</h3> : null}
            {points.map((point, index) => {
              const change = (patch: Partial<TripPoint>) => savePoints(points.map((item, i) => i === index ? { ...item, ...patch } : item));
              return <div className={`admin-form-grid ${styles.pointRow}`} key={index} role="group" aria-label={`Punto ${index + 1}`}>
                <InlinePlacePicker {...mapPanel(`stop-${legIndex}-${index}`)} label="Lugar" required value={point.name} point={point.point}
                  scope={publico ? "shared" : undefined} routeOptions={publico ? referenciasLocales(point.name) : undefined}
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
        {!publico && <details className={styles.legDetails} open={legs.length > 1 || undefined}>
          <summary>Recorridos, horarios y otras opciones</summary>
          {legs.map((leg, index) => {
            const change = (patch: Partial<Leg>) => changeLeg(index, patch);
            return <fieldset key={index} className="admin-form-grid">
              <legend>Recorrido {index + 1}</legend>
              {index > 0 ? place("Origen del recorrido", index, "origin") : null}
              {index < legs.length - 1 ? place("Destino del recorrido", index, "destination") : null}
              {(!isNew || index > 0) && <TemporalField label="Salida" kind="datetime-local" value={leg.departure} onValueChange={next => change({ departure: next })} />}
              <TemporalField label="Llegada" kind="datetime-local" value={leg.arrival} onValueChange={next => change({ arrival: next })} />
              <label>País<select value={leg.country} onChange={(event) => change({ country: event.target.value as Leg["country"] })}><option value="AR">Argentina</option><option value="CL">Chile</option><option value="AR_CL">Argentina y Chile</option></select></label>
              <label>Zona horaria de salida<select value={leg.zone} onChange={(event) => change({ zone: event.target.value as Leg["zone"] })}>{timezones.map((zone) => <option key={zone}>{zone}</option>)}</select></label>
              <label>Zona horaria de llegada<select value={leg.arrivalZone ?? ""} onChange={(event) => change({ arrivalZone: (event.target.value || undefined) as Leg["arrivalZone"] })}>
                <option value="">La misma que la salida</option>{timezones.map((zone) => <option key={zone}>{zone}</option>)}
              </select></label>
              <label className={styles.checkbox}><input type="checkbox" checked={leg.included} onChange={(event) => change({ included: event.target.checked })} /> Incluido en el paquete</label>
              {!showDescriptions ? <label className="span-2">Descripción<textarea maxLength={4000} value={leg.description} onChange={(event) => change({ description: event.target.value })} /></label> : null}
              {legs.length > 1 && <button type="button" className="ghost-button" onClick={() => removeLeg(index)}>Quitar recorrido {index + 1}</button>}
            </fieldset>;
          })}
          <button type="button" className="ghost-button" disabled={legs.length >= 200} onClick={() => {
            const last = legs.at(-1)!;
            setLegs([...legs, { ...emptyLeg, origin: last.destination, originPoint: last.destinationPoint, zone: last.arrivalZone ?? last.zone, country: last.country }]);
          }}>Agregar recorrido</button>
        </details>}
      </div>
    </section>
  );
}
