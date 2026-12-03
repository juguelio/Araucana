"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";
import { isDateKey } from "@/lib/operations/day-board";
import { lunesDe } from "@/lib/school-runs/week";

const views = [
  ["listado", "Listado"], ["semana", "Semana"], ["mes", "Mes"], ["mapa", "Mapa de recorridos"]
] as const;

export function BoardViews({ dateKey, active }: { dateKey: string; active: typeof views[number][0] }) {
  const search = useSearchParams();
  const mapDate = active === "mapa" ? search.get("date") : null;
  const week = active === "semana" ? calendarWeekStart(search.get("semana")) : null;
  const date = week && week !== lunesDe(dateKey) ? week : isDateKey(mapDate) ? mapDate : dateKey;
  return (
    <nav className="admin-tabs" aria-label="Vistas de Salidas del día">
      {views.map(([view, label]) => {
        const params = new URLSearchParams({ date });
        if (view !== "listado") params.set("vista", view);
        const filter = search.get("falta");
        if (filter) params.set("falta", filter);
        const salida = search.get("salida");
        if (salida && (view === "listado" || view === "mapa")) params.set("salida", salida);
        return <Link key={view} className="ghost-button" href={`/admin/salidas-del-dia?${params}`}
          aria-current={active === view ? "page" : undefined} data-active={active === view} prefetch={false}>{label}</Link>;
      })}
    </nav>
  );
}
