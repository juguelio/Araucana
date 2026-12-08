"use client";

import { useState } from "react";
import type { ComprobanteKind } from "@/lib/booking/comprobante";

/**
 * Copia al portapapeles el link del comprobante (#243). Para una salida regular es el boleto; para
 * aeropuerto, Chapelco y charter, el voucher. El admin lo necesita cuando el pasajero no dejó
 * teléfono: se lo pasa por donde pueda, sin tener que abrir el documento y copiar la barra de
 * direcciones. Si el navegador no permite el portapapeles, cae a un textarea temporal para que el
 * botón nunca quede muerto.
 */
async function copiar(texto: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return;
    }
  } catch {
    // El navegador tiene portapapeles pero lo niega (permisos, contexto raro): cae al textarea.
  }

  const area = document.createElement("textarea");
  area.value = texto;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  try {
    area.select();
    if (!document.execCommand("copy")) throw new Error("No se pudo copiar el enlace.");
  } finally {
    area.remove();
  }
}

export function CopiarVoucher({ url, kind = "voucher" }: { url: string; kind?: ComprobanteKind }) {
  const [estado, setEstado] = useState<"no" | "si" | "error">("no");
  const nombre = kind === "boleto" ? "boleto" : "voucher";
  const titulo = kind === "boleto" ? "Boleto" : "Voucher";

  return (
    <button
      type="button"
      className="ghost-button"
      title={`Copia el link del ${nombre} para mandárselo al pasajero`}
      onClick={async () => {
        try {
          await copiar(url);
          setEstado("si");
          setTimeout(() => setEstado("no"), 2000);
        } catch {
          setEstado("error");
        }
      }}
    >
      {estado === "si" ? `¡${titulo} copiado!` : estado === "error" ? "No se pudo copiar" : `Copiar ${nombre}`}
    </button>
  );
}
