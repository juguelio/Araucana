import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AirportDraggableMap } from "@/components/airport-draggable-map";
import { resolveMapPlace } from "@/lib/operations/route-map-places";
import { emptyLeg, MAX_TRIP_POINTS, pointsForLeg, timezones, type Leg, type TripCoordinates, type TripPoint } from "@/lib/special-trips/data";
import { TripPlaceInput } from "./trip-place-input";
import styles from "./trip-form.module.css";

type Props = {
  isNew: boolean;
  legs: Leg[];
  setLegs: (legs: Leg[]) => void;
  serviceDate: string;
  endDate: string;
  setServiceDate: (date: string) => void;
  setEndDate: (date: string) => void;
  currency: string;
  showDescriptions: boolean;
};

type Target = { leg: number; label: string } & (
  { field: "origin" | "destination" } | { field: "stop"; index: number }
);

function locationOf(target: Target) {
  return `${target.field === "stop" ? "de la" : "del"} ${target.label}`;
}

function readCoordinate(input: string, limit: number) {
  const decimal = input.trim().replace("−", "-").replace(",", ".");
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(decimal)) return null;
  const value = Number(decimal);
  return Math.abs(value) <= limit ? value : null;
}

function PointDialog({ label, initialName, initialPoint, onSave, onClose }: {
  label: string; initialName: string; initialPoint: TripCoordinates | null;
  onSave: (name: string, point: TripCoordinates | null) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [name, setName] = useState(initialName);
  const [latitude, setLatitude] = useState(initialPoint ? String(initialPoint[0]) : "");
  const [longitude, setLongitude] = useState(initialPoint ? String(initialPoint[1]) : "");
  const lat = readCoordinate(latitude, 90);
  const lng = readCoordinate(longitude, 180);
  const point: TripCoordinates | null = lat !== null && lng !== null ? [lat, lng] : null;
  const reference = resolveMapPlace(name);
  const referencePoint = reference?.coords;

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  function mark([newLat, newLng]: TripCoordinates) {
    setLatitude(String(newLat));
    setLongitude(String(newLng));
  }

  return createPortal(
    <dialog ref={dialog} className={styles.pointDialog} aria-labelledby={titleId} onCancel={onClose}>
      <h2 id={titleId}>Ubicación {label}</h2>
      <label>Nombre del lugar<input value={name} maxLength={500} onChange={(e) => {
        setName(e.target.value);
        setLatitude("");
        setLongitude("");
      }} /></label>
      {referencePoint && <button type="button" className={styles.pointLink}
        onClick={() => mark(referencePoint)}>Usar referencia de {reference.name}</button>}
      <AirportDraggableMap point={point} approximate={false} disabled={false}
        initialView={referencePoint ? { center: referencePoint, zoom: 12 } : { center: [-39.6, -70.8], zoom: 6 }}
        pointHint="Tocá el mapa o arrastrá el marcador para ajustar la ubicación."
        onSelect={mark} onMove={(location) => { mark(location); return true; }} />
      <details className={styles.coordinateFields}>
        <summary>Ingresar coordenadas</summary>
        <div><label>Latitud<input inputMode="decimal" value={latitude} placeholder="−40.1579" onChange={(e) => setLatitude(e.target.value)} /></label>
          <label>Longitud<input inputMode="decimal" value={longitude} placeholder="−71.3534" onChange={(e) => setLongitude(e.target.value)} /></label></div>
        {latitude.trim() && longitude.trim() && !point && <p className="field-error">La latitud debe estar entre −90 y 90, y la longitud entre −180 y 180.</p>}
      </details>
      {point && <p className="muted">Punto elegido · {point[0].toFixed(5)}, {point[1].toFixed(5)}</p>}
      <div className={styles.pointActions}>
        <button type="button" className="button" disabled={!name.trim() || !point} onClick={() => onSave(name.trim(), point)}>Confirmar ubicación</button>
        <button type="button" className="ghost-button" onClick={onClose}>Cancelar</button>
        {initialPoint && <button type="button" className={styles.pointLink} onClick={() => onSave(name.trim(), null)}>Quitar ubicación</button>}
      </div>
    </dialog>, document.body
  );
}

export function TripItinerary({ isNew, legs, setLegs, serviceDate, endDate, setServiceDate, setEndDate, currency, showDescriptions }: Props) {
  const [target, setTarget] = useState<Target | null>(null);
  const departureTime = legs[0].departure.split("T")[1] ?? "";

  function changeLeg(index: number, changes: Partial<Leg>) {
    setLegs(legs.map((leg, i) => i === index ? { ...leg, ...changes } : leg));
  }

  function changeDay(day: string) {
    setServiceDate(day);
    if (isNew && departureTime) changeLeg(0, { departure: `${day}T${departureTime}` });
  }

  function removeLeg(index: number) {
    const remaining = legs.filter((_, i) => i !== index);
    if (isNew && index === 0 && remaining[0].departure) setServiceDate(remaining[0].departure.slice(0, 10));
    setLegs(remaining);
  }

  function pointButton(item: Target, point: TripCoordinates | null | undefined) {
    const article = item.field === "stop" ? "la" : "el";
    return <button type="button" className={styles.pointLink}
      aria-label={point ? `Editar ubicación ${locationOf(item)}` : `Ubicar ${article} ${item.label} en el mapa`}
      onClick={() => setTarget(item)}>{point ? "Editar ubicación" : "Ubicar en el mapa"}</button>;
  }

  function place(label: string, index: number, field: "origin" | "destination", primary = false) {
    const pin = field === "origin" ? "originPoint" : "destinationPoint";
    const endpoint = field === "origin" ? "origen" : "destino";
    return <div data-trip-place-control className={primary ? "trip-search-field" : styles.placeControl}>
      <TripPlaceInput label={label} value={legs[index][field]} hasPoint={Boolean(legs[index][pin])}
        placeholder={primary ? "Buscá ciudad, dirección o lugar" : undefined}
        onChange={(name, point) => changeLeg(index, { [field]: name, [pin]: point })} />
      {pointButton({ field, leg: index, label: primary ? endpoint : `${endpoint} del recorrido ${index + 1}` }, legs[index][pin])}
    </div>;
  }

  const targetLeg = target && legs[target.leg];
  const targetStop = target?.field === "stop" && targetLeg ? pointsForLeg(targetLeg)[target.index] : null;
  const targetName = target && targetLeg ? target.field === "stop" ? targetStop?.name : targetLeg[target.field] : undefined;
  const targetPin = target?.field === "stop" ? targetStop?.point : target?.field === "origin" ? targetLeg?.originPoint : targetLeg?.destinationPoint;

  function saveLocation(name: string, point: TripCoordinates | null) {
    if (!target || !targetLeg) return;
    if (target.field === "stop") {
      const points = pointsForLeg(targetLeg).map((stop, i) => i === target.index ? { ...stop, name, point } : stop);
      changeLeg(target.leg, { points, stops: "" });
    } else {
      const pin = target.field === "origin" ? "originPoint" : "destinationPoint";
      changeLeg(target.leg, { [target.field]: name, [pin]: point });
    }
    setTarget(null);
  }

  return (
    <section className={styles.itinerary} aria-label="Fechas e itinerario">
      <div className={`trip-search-bar ${styles.itineraryBar}`} data-new={isNew || undefined}>
        {place("Desde", 0, "origin", true)}
        {place("Hacia", legs.length - 1, "destination", true)}
        <label className="trip-search-field">
          <span className="trip-search-label">{isNew ? "Día de salida" : "Fecha de inicio"}</span>
          <input name="serviceDate" type="date" required value={serviceDate} onChange={(event) => changeDay(event.target.value)} />
        </label>
        {isNew && <label className="trip-search-field">
          <span className="trip-search-label">Hora de salida</span>
          <input type="time" required value={departureTime} onChange={(event) =>
            changeLeg(0, { departure: event.target.value ? `${serviceDate}T${event.target.value}` : "" })} />
        </label>}
        <label className={`trip-search-field ${endDate ? "" : "trip-search-add"}`}>
          <span className="trip-search-label">Fecha de fin <small>(opcional)</small></span>
          <input name="endDate" type="date" min={serviceDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} />
        </label>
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

      <div className={`plain-card admin-section ${styles.section}`}>
        <h2>Puntos intermedios</h2>
        <p className={`muted ${styles.pointHint}`}>El importe de cada punto es informativo. El total del viaje se carga en «Precio y cobros».</p>
        {legs.map((leg, legIndex) => {
          const points = pointsForLeg(leg);
          const savePoints = (next: TripPoint[]) => changeLeg(legIndex, { points: next, stops: "" });
          return <div key={legIndex} className={styles.pointGroup}>
            {legs.length > 1 ? <h3>{[leg.origin, leg.destination].filter(Boolean).join(" → ") || `Recorrido ${legIndex + 1}`}</h3> : null}
            {points.map((point, index) => {
              const change = (patch: Partial<TripPoint>) => savePoints(points.map((item, i) => i === index ? { ...item, ...patch } : item));
              return <div className={`admin-form-grid ${styles.pointRow}`} key={index} role="group" aria-label={`Punto ${index + 1}`}>
                <div data-trip-place-control className={styles.placeControl}>
                  <TripPlaceInput label="Lugar" required value={point.name} hasPoint={Boolean(point.point)}
                    onChange={(name, location) => change({ name, point: location })} />
                  {pointButton({ leg: legIndex, field: "stop", index, label: `parada ${index + 1} del recorrido ${legIndex + 1}` }, point.point)}
                </div>
                <label>Fecha (opcional)<input type="date" value={point.date} onChange={(event) => change({ date: event.target.value })} /></label>
                <label>Importe opcional ({currency})<input inputMode="decimal" value={point.amount} onChange={(event) => change({ amount: event.target.value })} /></label>
                <button className="ghost-button" type="button" aria-label={`Quitar punto ${index + 1}`} onClick={() => savePoints(points.filter((_, i) => i !== index))}>Quitar</button>
              </div>;
            })}
            <button className={`trip-search-field trip-search-add ${styles.addPoint}`} type="button" disabled={points.length >= MAX_TRIP_POINTS}
              onClick={() => savePoints([...points, { name: "", date: "", amount: "", point: null }])}>
              <span className="trip-search-value"><span className="trip-search-add-icon" aria-hidden="true">+</span>Agregar punto intermedio</span>
            </button>
          </div>;
        })}
        <details className={styles.legDetails} open={legs.length > 1 || undefined}>
          <summary>Recorridos, horarios y otras opciones</summary>
          {legs.map((leg, index) => {
            const change = (patch: Partial<Leg>) => changeLeg(index, patch);
            return <fieldset key={index} className="admin-form-grid">
              <legend>Recorrido {index + 1}</legend>
              {index > 0 ? place("Origen del recorrido", index, "origin") : null}
              {index < legs.length - 1 ? place("Destino del recorrido", index, "destination") : null}
              {(!isNew || index > 0) && <label>Salida<input type="datetime-local" value={leg.departure} onChange={(event) => change({ departure: event.target.value })} /></label>}
              <label>Llegada<input type="datetime-local" value={leg.arrival} onChange={(event) => change({ arrival: event.target.value })} /></label>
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
        </details>
      </div>
      {target && targetName !== undefined && <PointDialog label={locationOf(target)} initialName={targetName} initialPoint={targetPin ?? null}
        onSave={saveLocation} onClose={() => setTarget(null)} />}
    </section>
  );
}
