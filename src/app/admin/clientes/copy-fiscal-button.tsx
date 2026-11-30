"use client";

import { useState } from "react";

/** Copia la ficha fiscal para pegarla en la factura sin volver a tipearla (#474). */
export function CopyFiscalButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "ok" | "error">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("ok");
      window.setTimeout(() => setState("idle"), 2000);
    } catch {
      setState("error");
    }
  }

  return (
    <button type="button" className="ghost-button" onClick={copy}>
      {state === "ok" ? "Copiado" : state === "error" ? "No se pudo copiar" : "Copiar datos fiscales"}
    </button>
  );
}
