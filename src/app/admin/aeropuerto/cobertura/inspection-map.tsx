"use client";

import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { useMemo, useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import type { Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import network from "@/lib/airport/data/sma-road-network.json";
import { streetNetwork } from "@/lib/airport/road-routing";
import { catalogueLodgings, lodgingDisplayName, municipalLodgingSuggestion } from "@/lib/airport/lodging-catalogue";
import { normalizePlaceText } from "@/lib/airport/place-search-area";
import { agregarTeselas } from "@/lib/maps/teselas";
import { distanceMeters } from "@/lib/driver/location";

const catalogue = catalogueLodgings.map(item => {
  const name = lodgingDisplayName(item);
  const { point } = municipalLodgingSuggestion(item);
  return { id: item.id, name, point, address: item.address, search: normalizePlaceText(name + " " + item.address) };
}).sort((a,b) => a.name.localeCompare(b.name, "es"));

const roads = streetNetwork(network.points, network.segments);
const center: [number, number] = [-40.1588, -71.3538];
const one = "#99400c", both = "#12649a";

function drawRoads(L: typeof import("leaflet"), map: LeafletMap) {
  const group = L.layerGroup().addTo(map);
  const draw = () => {
    group.clearLayers();
    if (map.getZoom() < 15) return;
    const bounds = map.getBounds().pad(.12);
    const occupied = new Set<string>();
    for (const [from,to,twoWay] of network.segments) {
      const a = network.points[from] as [number,number], b = network.points[to] as [number,number];
      if (!bounds.intersects(L.latLngBounds(a,b))) continue;
      const color = twoWay ? both : one;
      L.polyline([a,b], { color, opacity: .55, weight: 3, interactive: false }).addTo(group);
      const start = map.latLngToLayerPoint(a), end = map.latLngToLayerPoint(b);
      const delta = end.subtract(start);
      const count = Math.max(1, Math.ceil(start.distanceTo(end)/115));
      for (let i = 0; i < count; i++) {
        const mid = start.add(delta.multiplyBy((i + .5)/count));
        const key = Math.floor(mid.x/36) + "," + Math.floor(mid.y/36);
        if (occupied.has(key) || start.equals(end)) continue;
        occupied.add(key);
        const angle = Math.atan2(delta.y, delta.x);
        const icon = L.divIcon({ className: "road-direction", iconSize: [26,26],
          html: `<span style="color:${color};transform:rotate(${angle}rad)">${twoWay ? "↔" : "➜"}</span>` });
        L.marker(map.layerPointToLatLng(mid), { icon, interactive: false, keyboard: false, pane: "overlayPane" }).addTo(group);
      }
    }
  };
  map.on("moveend", draw);
  draw();
  return () => { map.off("moveend", draw); group.remove(); };
}

type Props = {
  points: Record<string, PickupPoint>;
  save: (id: string, previous: PickupPoint | null, point: PickupPoint) => Promise<{ error: string | null }>;
};

export default function InspectionMap({ points, save }: Props) {
  const places = useMemo(() => catalogue.map(p => ({ ...p, point: points[p.id] ?? p.point })), [points]);
  const [draft, setDraft] = useState<PickupPoint>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<LeafletMap>();
  const [query, setQuery] = useState("");
  const [selectedId, select] = useState<string>();
  const selected = places.find(p => p.id === selectedId);
  const [directions, showDirections] = useState(true);
  const [hotels, showHotels] = useState(true);
  const [far, setFar] = useState(false);
  const [failed, setFailed] = useState(false);
  const term = normalizePlaceText(query);
  const results = term && !selected ? places.filter(p => p.search.includes(term)).slice(0, 10) : [];
  const point = draft ?? selected?.point;
  const locked = busy || !!draft;

  async function commit() {
    if (!selected || !draft || busy) return;
    setBusy(true);
    try {
      const result = await save(selected.id, selected.point, draft);
      if (result.error) setMessage(result.error);
      else {
        setDraft(undefined);
        setMessage("Entrada guardada en el catálogo.");
      }
    } catch {
      setMessage("No se pudo guardar. Volvé a intentar.");
    } finally {
      setBusy(false);
    }
  }
  const stop = point && roads.snap({ latitude: point[0], longitude: point[1] });

  useEffect(() => {
    if (!host.current) return;
    const instance = L.map(host.current, { preferCanvas: true }).setView(center, 16);
    agregarTeselas(L, instance).on("tileerror", () => setFailed(true)).on("tileload", () => setFailed(false));
    instance.attributionControl.addAttribution('Red vial © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
    instance.on("zoomend", () => setFar(instance.getZoom() < 15));
    const observer = new ResizeObserver(() => instance.invalidateSize());
    observer.observe(host.current);
    setMap(instance);
    return () => { observer.disconnect(); instance.remove(); };
  }, []);

  useEffect(() => {
    if (map && directions) return drawRoads(L, map);
  }, [map, directions]);

  useEffect(() => {
    if (!map || !hotels) return;
    const layer = L.layerGroup().addTo(map);
    for (const place of places) {
      if (place.id === selectedId || !place.point || !place.search.includes(term)) continue;
      const text = document.createElement("span");
      text.textContent = place.name + " · " + place.address;
      L.circleMarker(place.point, { radius: 6, color: "white", weight: 2, bubblingMouseEvents: false, fillColor: "#702696", fillOpacity: 1 })
        .bindTooltip(text).on("click", () => { if (!locked) { select(place.id); setMessage(""); } }).addTo(layer);
    }
    return () => { layer.remove(); };
  }, [map, hotels, term, places, locked, selectedId]);

  useEffect(() => {
    if (map && selected?.point) map.setView(selected.point, 18);
  }, [map, selected]);

  useEffect(() => {
    if (!map || !selected || busy) return;
    function move({ latlng }: L.LeafletMouseEvent) {
      setDraft([latlng.lat, latlng.lng]);
      setMessage("");
    }
    map.on("click", move);
    return () => { map.off("click", move); };
  }, [map, selected, busy]);

  useEffect(() => {
    if (!map || !point) return;
    const layer = L.layerGroup().addTo(map);
    const snap = roads.snap({ latitude: point[0], longitude: point[1] });
    if (snap) {
      L.polyline([point, snap.point], { color: "#241433", dashArray: "4 4", interactive: false }).addTo(layer);
      L.circleMarker(snap.point, { radius: 5, color: "#111", fillColor: "#fff", fillOpacity: 1 }).addTo(layer);
    }
    const marker = L.marker(point, {
      draggable: !busy, title: "Arrastrá hasta la entrada", autoPan: true,
      icon: L.divIcon({ className: "inspection-pin", iconSize: [28,28], iconAnchor: [14,30] })
    }).addTo(layer);
    marker.on("dragend", () => {
      const { lat, lng } = marker.getLatLng();
      setDraft([lat, lng]);
      setMessage("");
    });
    return () => { layer.remove(); };
  }, [map, point, busy]);

  return <section className="plain-card admin-section inspection">
    <h2>Sentidos de circulación y alojamientos</h2>
    <p className="muted">Las flechas muestran la red que usa Araucana para calcular recorridos al {network.updated.slice(0,10).split("-").reverse().join("/")}. Verificá la señalización y la entrada real de cada alojamiento.</p>
    <div className="inspection-tools">
      <label><input type="checkbox" checked={directions} onChange={e => showDirections(e.target.checked)} /> Sentidos</label>
      <strong style={{color:one}}>➜ Mano única</strong><strong style={{color:both}}>↔ Doble mano</strong>
      <label><input type="checkbox" checked={hotels} onChange={e => showHotels(e.target.checked)} /> <span style={{color:"#702696"}}>● Alojamientos</span></label>
      <button type="button" className="ghost-button" disabled={locked} onClick={() => { select(undefined); setQuery(""); map?.setView(center,16); }}>Volver al centro</button>
    </div>
    <div className="inspection-body">
      <div className="inspection-list">
        <input type="search" aria-label="Buscar alojamiento o dirección" placeholder="Nombre o dirección" value={query} disabled={locked}
          onChange={e => { setQuery(e.target.value); setMessage(""); select(undefined); showHotels(true); }} />
        {!term && !selected && <small>Buscá por nombre o dirección, o tocá un punto violeta del mapa.</small>}
        {selected && <div className="inspection-detail" aria-live="polite">
          <strong>{selected.name}</strong><br/>{selected.address}
          {point && <div>{point[0].toFixed(6)}, {point[1].toFixed(6)}</div>}
          <div>{!point ? "Sin coordenadas en el catálogo" : !stop ? "Sin calle a menos de 75 m" :
            "◎ Punto de la ruta a " + Math.round(distanceMeters({latitude:point[0],longitude:point[1]}, {latitude:stop.point[0],longitude:stop.point[1]})) + " m del pin"}</div>
          {stop?.uncertain && <strong>Revisar lado de ascenso</strong>}
          <p>{point ? "Arrastrá el pin o tocá el mapa para marcar la entrada." : "Tocá el mapa para marcar la entrada."}</p>
          {draft && <button type="button" className="primary-button" onClick={commit} disabled={busy}>{busy ? "Guardando…" : "Guardar entrada"}</button>}
          <button type="button" className="ghost-button" disabled={busy} onClick={() => {
            if (draft) { setDraft(undefined); if (selected.point) map?.setView(selected.point,18); }
            else { select(undefined); setQuery(""); }
            setMessage("");
          }}>{draft ? "Cancelar" : "Cerrar ficha"}</button>
          {message && <p role="status">{message}</p>}
        </div>}
        {term && !selected && <div className="inspection-results">
          {!results.length && <p>Sin coincidencias</p>}
          {results.map(p => <button type="button" key={p.id}
            onClick={() => { select(p.id); showHotels(true); setMessage(""); }}>
            {p.name}<small>{p.address}{!p.point && " · Sin coordenadas"}</small>
          </button>)}
        </div>}
      </div>
      <div className="inspection-view">
        <div className="inspection-map" ref={host} aria-label="Mapa de calles y alojamientos" />
        {(failed || (far && directions)) && <span role="status">{failed ? "No se pudo cargar el mapa de fondo" : "Acercá el mapa para ver los sentidos"}</span>}
      </div>
    </div>
  </section>;
}
