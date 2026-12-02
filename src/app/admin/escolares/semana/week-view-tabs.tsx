"use client";

import { useSearchParams } from "next/navigation";
import { SelectorDeVista, vistasDeModulo } from "@/components/modulo/modulo";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";
import { weekFocus } from "@/lib/admin/monthly-calendar";

export function SchoolWeekTabs({ start, today, tipo, byDriver }: {
  start: string; today: string; tipo: string | null; byDriver: boolean;
}) {
  const params = useSearchParams();
  const week = calendarWeekStart(params.get("semana")) ?? start;
  const date = weekFocus(week, today, params.get("fecha"));
  const suffix = tipo ? `&tipo=${tipo}` : "";
  const weekHref = `/admin/escolares/semana?semana=${week}${byDriver ? "&vista=chofer" : ""}${suffix}`;
  const monthHref = `/admin/escolares/mes?mes=${date.slice(0, 7)}&fecha=${date}${suffix}`;
  return <SelectorDeVista actual="semana" opciones={vistasDeModulo(weekHref, `/admin/escolares?fecha=${date}${suffix}`, undefined, monthHref)} />;
}
