"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import "@/components/recorrido-mapa.css";
import type { ParadaDelViaje } from "@/lib/special-trips/pedido-web";

/**
 * El recorrido del viaje especial en el mapa: los lugares numerados en orden (origen, puntos intermedios
 * y destino de cada tramo), unidos por una línea punteada orientativa. Sólo lectura.
 */
export function MapaDelViaje({ paradas }: { paradas: ParadaDelViaje[] }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<LeafletMap | null>(null);
  const [fallo, setFallo] = useState(false);
  const ubicadas = paradas.filter((parada) => parada.punto);

  useEffect(() => {
    if (!ubicadas.length) return;
    let cancelado = false;
    async function armar() {
      const L = await import("leaflet");
      if (cancelado || !contenedor.current) return;
      const instancia = L.map(contenedor.current, { scrollWheelZoom: false });
      mapa.current = instancia;
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19
      }).addTo(instancia);
      const puntos = ubicadas.map((parada) => parada.punto!);
      if (puntos.length > 1) L.polyline(puntos, { dashArray: "6 8", color: "#1f5c4a", weight: 4, opacity: 0.75 }).addTo(instancia);
      for (const parada of ubicadas) {
        const texto = `${parada.numero}. ${parada.nombre} · tramo ${parada.tramo}`;
        L.marker(parada.punto!, {
          icon: L.divIcon({ className: "recorrido-mapa-parada", html: String(parada.numero), iconSize: [28, 28] }),
          title: texto
        }).bindTooltip(texto).addTo(instancia);
      }
      if (puntos.length > 1) instancia.fitBounds(L.latLngBounds(puntos), { padding: [36, 36], maxZoom: 15 });
      else instancia.setView(puntos[0], 15);
    }
    void armar().catch(() => { if (!cancelado) setFallo(true); });
    return () => {
      cancelado = true;
      mapa.current?.remove();
      mapa.current = null;
    };
    // Las paradas llegan del servidor y no cambian mientras la ficha está abierta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sinUbicar = paradas.filter((parada) => !parada.punto);
  return (
    <div className="recorrido-mapa-cuerpo">
      {!ubicadas.length ? null : fallo ? <p className="muted">No se pudo cargar el mapa.</p> : (
        <div ref={contenedor} className="recorrido-mapa-lienzo" role="img"
          aria-label={`Mapa del viaje: ${ubicadas.map((parada) => `${parada.numero}. ${parada.nombre}`).join(", ")}`} />
      )}
      {sinUbicar.length ? (
        <p className="recorrido-mapa-sin-ubicar">
          <strong>Sin punto en el mapa:</strong> {sinUbicar.map((parada) => `${parada.numero}. ${parada.nombre}`).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}
