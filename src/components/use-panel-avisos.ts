"use client";

import { useEffect, useEffectEvent } from "react";

// El servidor renueva el canal antes de que expire la función. Al reconectar
// entrega el estado actual para cubrir el intervalo sin conexión.
export function usePanelAvisos(body: string | null, recibir: (linea: string) => void, mantenerOculto = false, ruta = "/api/admin/avisos") {
  const evento = useEffectEvent(recibir);
  useEffect(() => {
    if (!body) return;
    const payload = body;
    let actual: AbortController | undefined;
    let timer: number | undefined;
    let espera = 1000;
    function parar() {
      window.clearTimeout(timer);
      actual?.abort();
      actual = undefined;
    }
    async function conectar() {
      if (actual || (!mantenerOculto && document.hidden) || !navigator.onLine) return;
      window.clearTimeout(timer);
      const controller = new AbortController();
      actual = controller;
      try {
        const response = await fetch(ruta, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: payload, signal: controller.signal
        });
        if (response.status === 404) { evento("eliminada"); return; }
        if (!response.ok || !response.body) throw new Error();
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          const lines = (buffer + value).split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line || controller.signal.aborted) continue;
            if (line === "listo") espera = 1000;
            evento(line);
          }
        }
      } catch {
        if (!controller.signal.aborted) evento("error");
      } finally {
        if (actual === controller) actual = undefined;
      }
      if (controller.signal.aborted) return;
      timer = window.setTimeout(conectar, espera);
      espera = Math.min(30_000, espera * 2);
    }
    function visibilidad() {
      if (document.hidden && !mantenerOculto) parar();
      else void conectar();
    }
    void conectar();
    window.addEventListener("offline", parar);
    window.addEventListener("online", conectar);
    window.addEventListener("pagehide", parar);
    window.addEventListener("pageshow", conectar);
    document.addEventListener("visibilitychange", visibilidad);
    return () => {
      parar();
      window.removeEventListener("offline", parar);
      window.removeEventListener("online", conectar);
      window.removeEventListener("pagehide", parar);
      window.removeEventListener("pageshow", conectar);
      document.removeEventListener("visibilitychange", visibilidad);
    };
  }, [body, mantenerOculto, ruta]);
}
