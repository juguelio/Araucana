"use client";

import { useRef, useState } from "react";
import { importarReporteYpfAction } from "./actions";

/**
 * Subir el `.xlsx` de YPF Ruta. Se manda tal cual al servidor: el archivo no se guarda, sólo se
 * leen las cargas. El botón se bloquea mientras sube para que nadie mande el mismo reporte dos veces
 * por impaciencia (el importador es idempotente igual, pero mejor no depender de eso).
 */
export function FormularioDeReporte() {
  const [enviando, setEnviando] = useState(false);
  const [nombre, setNombre] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={formRef}
      action={importarReporteYpfAction}
      onSubmit={() => setEnviando(true)}
      className="consumos-importar"
    >
      <label className="muted" htmlFor="archivo">Reporte de consumos de YPF Ruta (.xlsx)</label>
      <input
        id="archivo"
        name="archivo"
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        required
        onChange={(e) => setNombre(e.target.files?.[0]?.name ?? "")}
      />
      <button type="submit" className="primary-button" disabled={!nombre || enviando}>
        {enviando ? "Importando…" : "Importar reporte"}
      </button>
    </form>
  );
}
