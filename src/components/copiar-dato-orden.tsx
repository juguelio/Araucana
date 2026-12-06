"use client";

import { useState } from "react";

export function CopiarDatoOrden({ dato, tipo }: { dato: string; tipo: "nombre" | "teléfono" }) {
  const [mensaje, setMensaje] = useState("");
  return <span className="no-print orden-copiar">
    <button type="button" title={`Copiar ${tipo}`} aria-label={`Copiar ${tipo} de pasajero: ${dato}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(dato);
          setMensaje("Copiado");
        } catch {
          setMensaje("Seleccioná el texto para copiarlo.");
        }
      }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
      </svg>
    </button>
    {mensaje && <small role="status">{mensaje}</small>}
  </span>;
}
