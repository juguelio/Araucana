"use client";

import { useState } from "react";
import { usePanelAvisos } from "@/components/use-panel-avisos";

export function AvisoEdicion({ code, version }: { code: string; version?: string }) {
  const [nombres, setNombres] = useState<string[]>([]);
  const [cambio, setCambio] = useState(false);
  const [sinConexion, setSinConexion] = useState(false);
  usePanelAvisos(version ? JSON.stringify({ code, version }) : null, linea => {
    if (linea === "listo") return;
    if (linea === "eliminada") return setCambio(true);
    if (linea === "error") return setSinConexion(true);
    const datos = JSON.parse(linea) as { nombres: string[]; cambio: boolean };
    setSinConexion(false);
    setNombres(datos.nombres);
    if (datos.cambio) setCambio(true);
  }, true);
  if (cambio) return <p role="alert" className="form-alert error reservation-edit-wide">
    La reserva cambió mientras la editabas. Tu borrador sigue acá. Para evitar sobrescribir los cambios,
    {" "}<a href={`/admin/reservas/${encodeURIComponent(code)}/editar`} target="_blank" rel="noopener noreferrer">abrí la versión actual en otra pestaña</a>.
  </p>;
  if (sinConexion) return <p role="status" className="form-alert">No se pudo comprobar quién está editando. Se verificará la reserva al guardar.</p>;
  if (!nombres.length) return null;
  return <p role="status" className="form-alert reservation-edit-wide">
    {nombres.join(", ")} también {nombres.length === 1 ? "está editando" : "están editando"} esta reserva.
  </p>;
}
