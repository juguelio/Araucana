"use client";

import { type ReactNode, useState, useTransition } from "react";
import { restablecerRecorridoAction } from "@/app/admin/aeropuerto/orden-de-servicio/ver/actions";
import { ServiceOrderPrintButton } from "./service-print-selection";

type OrdenAccionesProps = {
  documentId: string;
  children?: ReactNode;
  excelHref: string | null;
  link: string | null;
  /** Para volver al orden sugerido; sólo cuando la orden tiene algo ordenado a mano. */
  restablecer?: { date: string; flightId: string; codes: string[] } | null;
};

export function OrdenAcciones({ documentId, excelHref, link, restablecer, children }: OrdenAccionesProps) {
  const [copiado, setCopiado] = useState<"no" | "si" | "error">("no");
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  async function copiar() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiado("si");
    } catch {
      setCopiado("error");
      window.prompt("Copiá el link para el chofer", link);
    }
  }

  function volverAlSugerido() {
    if (!restablecer) return;
    startTransition(async () => {
      const resultado = await restablecerRecorridoAction(restablecer);
      setMensaje(resultado.error ?? null);
    });
  }

  return (
    <div className="orden-bloque-acciones no-print">
      <ServiceOrderPrintButton documentId={documentId} />
      {excelHref ? <a className="ghost-button" href={excelHref}>Descargar Excel</a> : null}
      {children}
      {link ? (
        <button className="ghost-button" type="button" onClick={copiar} title="Se abre sin usuario y vence al día siguiente del servicio.">
          {copiado === "si" ? "Link copiado" : copiado === "error" ? "Copiá el link" : "Copiar link de la orden"}
        </button>
      ) : null}
      {restablecer ? (
        <button className="ghost-button" type="button" onClick={volverAlSugerido} disabled={pendiente}>
          {pendiente ? "Restableciendo…" : "Orden sugerido"}
        </button>
      ) : null}
      {mensaje ? <span className="orden-recorrida-error" role="alert">{mensaje}</span> : null}
    </div>
  );
}
