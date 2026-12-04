"use client";

import { useState } from "react";
import { importarReporteYpfAction } from "./actions";

/**
 * Subir el `.xlsx` de YPF Ruta. Se manda tal cual al servidor: el archivo no se guarda, sólo se
 * leen las cargas. El botón se bloquea mientras sube para que nadie mande el mismo reporte dos veces
 * por impaciencia (el importador es idempotente igual, pero mejor no depender de eso).
 */
export function FormularioDeReporte() {
  const [enviando, setEnviando] = useState(false);
  const [nombre, setNombre] = useState("");

  return (
    <form action={importarReporteYpfAction} onSubmit={() => setEnviando(true)} className="consumos-importar">
      <label className="consumos-archivo" data-elegido={nombre ? true : undefined}>
        <input
          name="archivo"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          required
          onChange={(e) => setNombre(e.target.files?.[0]?.name ?? "")}
        />
        <span className="consumos-archivo-boton">{nombre ? "Cambiar archivo" : "Elegir el reporte"}</span>
        <span className="consumos-archivo-nombre">{nombre || "Ningún archivo elegido"}</span>
      </label>
      <button type="submit" className="button" disabled={!nombre || enviando}>
        {enviando ? "Importando…" : "Importar"}
      </button>
    </form>
  );
}
