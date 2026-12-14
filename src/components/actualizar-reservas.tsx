"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import "./actualizar-reservas.css";

export function ActualizarReservas({ suscripcion, tablero = false }: { suscripcion?: string; tablero?: boolean }) {
  const mensaje = tablero ? "Actualizando vuelos y cupos…" :
    suscripcion ? "Cambió la orden. Actualizando…" : "Cambios en reservas. Actualizando…";
  const router = useRouter();
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    let activo = true;
    let conexion: AbortController | undefined;
    let reintento: number | undefined;
    let ocultar: number | undefined;
    let actualizar: number | undefined;
    let espera = 1000;

    function cambio() {
      window.clearTimeout(actualizar);
      actualizar = window.setTimeout(() => {
        router.refresh();
        setAviso(mensaje);
        window.clearTimeout(ocultar);
        ocultar = window.setTimeout(() => setAviso(""), 3500);
      }, 150);
    }

    async function conectar() {
      if (!activo || conexion || document.hidden || !navigator.onLine) return;
      window.clearTimeout(reintento);
      const actual = new AbortController();
      conexion = actual;
      try {
        const respuesta = await fetch("/api/orden/cambios", {
          method: "POST", body: suscripcion ?? JSON.stringify({ listado: true }), signal: actual.signal,
          headers: { "Content-Type": "application/json" }
        });
        if (respuesta.status === 403) {
          router.refresh();
          return;
        }
        if (respuesta.redirected) { router.refresh(); return; }
        if (!respuesta.ok || !respuesta.body) throw new Error();
        const lector = respuesta.body.pipeThrough(new TextDecoderStream()).getReader();
        let resto = "";
        while (activo) {
          const { done, value } = await lector.read();
          if (done) break;
          const lineas = (resto + value).split("\n");
          resto = lineas.pop() ?? "";
          for (const linea of lineas) {
            if (linea === "listo") {
              espera = 1000;
              setAviso("");
              // Cubre cambios entre la primera lectura y LISTEN o durante una desconexión.
              router.refresh();
            } else if (linea === "cambio") cambio();
          }
        }
      } catch {
        if (actual.signal.aborted) return;
      } finally {
        if (conexion === actual) conexion = undefined;
      }
      if (!activo || actual.signal.aborted) return;
      if (espera > 1000) setAviso("Reconectando…");
      reintento = window.setTimeout(conectar, espera);
      espera = Math.min(30_000, espera * 2);
    }

    function visibilidad() {
      if (!document.hidden && navigator.onLine) void conectar();
      else {
        conexion?.abort();
        conexion = undefined;
      }
    }
    void conectar();
    document.addEventListener("visibilitychange", visibilidad);
    window.addEventListener("online", visibilidad);
    window.addEventListener("offline", visibilidad);
    return () => {
      activo = false;
      conexion?.abort();
      window.clearTimeout(reintento);
      window.clearTimeout(ocultar);
      window.clearTimeout(actualizar);
      document.removeEventListener("visibilitychange", visibilidad);
      window.removeEventListener("online", visibilidad);
      window.removeEventListener("offline", visibilidad);
    };
  }, [router, suscripcion, mensaje]);

  return aviso ? <div className="reservas-aviso-push no-print" role="status">{aviso}</div> : null;
}
