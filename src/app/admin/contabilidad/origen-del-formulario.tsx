"use client";

import { useSearchParams } from "next/navigation";

export function OrigenDelFormulario({ seccion }: { seccion: string }) {
  const query = useSearchParams();
  return <>
    <input type="hidden" name="volverSeccion" value={seccion} />
    <input type="hidden" name="consultaOrigen" value={query.toString()} />
  </>;
}
