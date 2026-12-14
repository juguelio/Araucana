"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { usePanelAvisos } from "@/components/use-panel-avisos";

const ruta = "/api/admin/caja/avisos";

export function CajaEnVivo({ fecha }: { fecha: string }) {
  const router = useRouter();
  const timer = useRef<number | undefined>(undefined);
  const [error, setError] = useState(false);
  usePanelAvisos(JSON.stringify({ fecha }), linea => {
    if (linea === "error") return setError(true);
    setError(false);
    if (timer.current !== undefined) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      router.refresh();
    }, 150);
  }, false, ruta);
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  return error ? <p role="status">Reconectando Caja. Los totales pueden estar desactualizados.</p> : null;
}

export function AvisoCarga({ fecha, tipo }: { fecha: string; tipo: string }) {
  const [cargas, setCargas] = useState<string[]>([]);
  const [cambio, setCambio] = useState(false);
  const [error, setError] = useState(false);
  usePanelAvisos(JSON.stringify({ fecha, tipo }), linea => {
    if (linea === "listo") return;
    if (linea === "error") return setError(true);
    if (linea === "movimiento") return setCambio(true);
    setError(false);
    setCargas(JSON.parse(linea));
  }, true, ruta);
  if (!error && !cargas.length && !cambio) return null;
  return <div role="alert" className="form-alert">
    {error ? "No se pudo comprobar quién más está cargando. " : cargas.map(c => c + ". ").join("")}
    {cambio && "Se modificó la caja mientras cargabas. "}
    Antes de confirmar, verificá que el movimiento no esté duplicado.
  </div>;
}
