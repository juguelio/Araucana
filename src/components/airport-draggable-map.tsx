"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import type { PickupPrecision } from "@/lib/airport/place-suggestions";
import "leaflet/dist/leaflet.css";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import styles from "./airport-address-map.module.css";

export function AirportDraggableMap({ point, approximate, precision, pointHint, initialView, focusZoom, expanded = false, scrollWheelZoom = false, disabled, onMove, onSelect }: {
  point: PickupPoint | null;
  approximate: boolean;
  precision?: PickupPrecision | null;
  pointHint?: string;
  initialView?: { center: PickupPoint; zoom: number };
  focusZoom?: number;
  expanded?: boolean;
  scrollWheelZoom?: boolean;
  disabled: boolean;
  onMove: (point: PickupPoint) => boolean;
  onSelect: (point: PickupPoint) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const firstView = useRef(initialView);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const select = useEffectEvent(({ lat, lng }: { lat: number; lng: number }) => {
    if (!disabled) onSelect([lat, lng]);
  });
  const finishDrag = useEffectEvent((pin: Marker) => {
    const { lat, lng } = pin.getLatLng();
    if ((disabled || !onMove([lat, lng])) && point) pin.setLatLng(point);
  });

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !container.current) return;
      const view = firstView.current;
      const instance = L.map(container.current, { scrollWheelZoom: false }).setView(view?.center ?? [-40.153, -71.344], view?.zoom ?? 14);
      map.current = instance;
      instance.on("click", (event) => select(event.latlng));
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19
      }).addTo(instance);
      const pin = L.marker(instance.getCenter(), {
        draggable: true,
        title: "Arrastrá el marcador para ajustar el punto",
        icon: L.divIcon({ className: styles.pickupMarker, iconSize: [28, 28] })
      });
      pin.on("dragend", () => finishDrag(pin));
      marker.current = pin;
      setReady(true);
    }).catch(() => { if (!cancelled) setFailed(true); });

    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !map.current) return;
    if (scrollWheelZoom) map.current.scrollWheelZoom.enable();
    else map.current.scrollWheelZoom.disable();
  }, [ready, scrollWheelZoom]);

  useEffect(() => {
    const instance = map.current;
    const pin = marker.current;
    if (!ready || !instance || !pin) return;
    if (!point) {
      pin.remove();
      return;
    }
    const alreadyVisible = instance.hasLayer(pin);
    pin.setLatLng(point).addTo(instance);
    if (focusZoom !== undefined || !alreadyVisible || !instance.getBounds().contains(point)) {
      instance.setView(point, focusZoom ?? (precision === "street" ? 15 : 18), { animate: false });
    }
    if (disabled) pin.dragging?.disable();
    else pin.dragging?.enable();
  }, [point, precision, focusZoom, disabled, ready]);

  return (
    <div className={styles.map}>
      <div className={styles.zoneMap}>
        <div ref={container} className={styles.zoneCanvas} data-expanded={expanded || undefined} role="region" aria-label="Mapa del punto del traslado" />
      </div>
      {ready && point ? (
        <p className="muted">{pointHint ?? (precision === "street"
          ? "Encontramos la calle, pero no la altura exacta. Arrastrá el marcador hasta la entrada y confirmalo."
          : approximate
            ? "Este lugar es una referencia. Arrastrá el marcador hasta el punto exacto y confirmalo."
            : "Arrastrá el marcador hasta el punto correcto y confirmalo.")}</p>
      ) : null}
      {ready && !point ? <p className="muted">Tocá el mapa para marcar el punto exacto.</p> : null}
      {failed ? <p className="field-error" role="alert">No pudimos cargar el mapa.</p> : null}
    </div>
  );
}
