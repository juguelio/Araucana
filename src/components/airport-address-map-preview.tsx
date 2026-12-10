"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import "leaflet/dist/leaflet.css";
import styles from "./airport-address-map.module.css";

export function AirportAddressMapPreview({ point: [latitude, longitude] }: { point: PickupPoint }) {
  const canvas = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = canvas.current;
    if (!host) return;
    let map: LeafletMap | undefined;
    let loading = false;
    let disposed = false;

    // El mapa de la ficha empieza plegado. Esperá a tener espacio para cargarlo y centrarlo.
    const observer = new ResizeObserver(([entry]) => {
      if (!entry.contentRect.width || !entry.contentRect.height) return;
      if (map) {
        map.invalidateSize();
        return;
      }
      if (loading) return;
      loading = true;
      void import("leaflet").then(L => {
        if (disposed) return;
        const location: PickupPoint = [latitude, longitude];
        map = L.map(host, { scrollWheelZoom: true }).setView(location, 16);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          maxZoom: 19
        }).addTo(map);
        L.marker(location, {
          title: "Ubicación de la dirección",
          icon: L.divIcon({ className: styles.pickupMarker, iconSize: [28, 28] })
        }).addTo(map);
      }).catch(() => { if (!disposed) setFailed(true); });
    });
    observer.observe(host);
    return () => {
      disposed = true;
      observer.disconnect();
      map?.remove();
    };
  }, [latitude, longitude]);

  return <>
    <div ref={canvas} className={styles.previewCanvas} role="region" aria-label="Ubicación de la dirección en OpenStreetMap" hidden={failed} />
    {failed && <p role="status" className="muted">No se pudo cargar el mapa.</p>}
  </>;
}
