"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { isDateKey } from "@/lib/operations/day-board";

export function BoardViews({ dateKey, map }: { dateKey: string; map: boolean }) {
  const search = useSearchParams();
  const selected = search.get("date");
  const date = isDateKey(selected) ? selected : dateKey;
  const params = new URLSearchParams({ date });
  for (const name of ["falta", "page", "programadas", "ppage", "salida"]) {
    const value = search.get(name);
    if (value) params.set(name, value);
  }
  const href = `/admin/salidas-del-dia?${params.toString()}`;
  return (
    <nav className="admin-tabs" aria-label="Vistas de Salidas del día">
      <Link className="ghost-button" href={href} aria-current={map ? undefined : "page"} data-active={!map}>Listado</Link>
      <Link className="ghost-button" href={`${href}&vista=mapa`} aria-current={map ? "page" : undefined} data-active={map} prefetch={false}>Mapa de recorridos</Link>
    </nav>
  );
}
