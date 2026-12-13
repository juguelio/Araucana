"use client";

import { useSearchParams } from "next/navigation";
import { ChipsDeFiltro, SelectorDeVista } from "@/components/modulo/modulo";
import agenda from "@/components/service-agenda/agenda.module.css";
import { isDateKey } from "@/lib/operations/day-board";

type BoardView = "listado" | "mes" | "mapa";

export function BoardViews({ dateKey, active }: { dateKey: string; active: BoardView }) {
  const search = useSearchParams();
  const mapDate = active === "mapa" ? search.get("date") : null;
  const date = isDateKey(mapDate) ? mapDate : dateKey;

  function href(view: BoardView) {
    const params = new URLSearchParams({ date });
    if (view !== "listado") params.set("vista", view);
    const filter = search.get("falta");
    if (filter) params.set("falta", filter);
    const salida = search.get("salida");
    if (salida && view !== "mes") params.set("salida", salida);
    return `/admin/salidas-del-dia?${params}`;
  }

  return <div className={`sd-views ${agenda.views}`}>
    <SelectorDeVista actual={active} opciones={[
      { id: "listado", etiqueta: "Listado", href: href("listado") },
      { id: "mes", etiqueta: "Mes", href: href("mes") }
    ]} />
    <ChipsDeFiltro etiqueta="Recorridos" actual={active} filtros={[
      { id: "mapa", etiqueta: "Mapa de recorridos", href: href("mapa") }
    ]} />
  </div>;
}
