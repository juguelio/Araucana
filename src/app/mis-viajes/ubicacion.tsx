"use client";
import { useEffect, useState } from "react";

type Point = { lat: number; lng: number; at: string };
const hora = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Salta",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

type Props = { id: string; special?: boolean };

export function Ubicacion({ id, special }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Ver dónde está mi combi</summary>
      {open && <Posicion id={id} special={special} />}
    </details>
  );
}

function Posicion({ id, special }: Props) {
  const [point, setPoint] = useState<Point | null | undefined>();
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function leer() {
      try {
        const r = await fetch("/mis-viajes/ubicacion/" + encodeURIComponent(id) + (special ? "?tipo=especial" : ""), {
          cache: "no-store",
          signal: controller.signal
        });
        const data: Point | null = r.ok ? await r.json() : null;
        if (!controller.signal.aborted) setPoint(data);
      } catch {
        if (!controller.signal.aborted) setPoint(null);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(leer, 15000);
      }
    }
    void leer();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, special]);
  useEffect(() => {
    if (!point) return;
    const timer = setTimeout(() => setPoint(null), Math.max(0, Date.parse(point.at) + 90000 - Date.now()));
    return () => clearTimeout(timer);
  }, [point]);
  if (!point)
    return (
      <p role="status">
        {point === undefined
          ? "Buscando la combi…"
          : "Todavía no hay una posición reciente para esta salida."}
      </p>
    );
  const box = [point.lng - 0.012, point.lat - 0.008, point.lng + 0.012, point.lat + 0.008].join(",");
  return (
    <div>
      <p>Última señal a las {hora.format(new Date(point.at))}</p>
      <iframe
        title="Posición de tu combi"
        referrerPolicy="no-referrer"
        width="100%"
        height="240"
        src={`https://www.openstreetmap.org/export/embed.html?bbox=${box}&layer=mapnik&marker=${point.lat},${point.lng}`}
      />
    </div>
  );
}
