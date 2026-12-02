"use client";

import { useSearchParams } from "next/navigation";
import { SelectorDeVista, vistasDeModulo } from "@/components/modulo/modulo";
import { weekFocus, calendarMonth, rangoMes } from "@/lib/admin/monthly-calendar";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";
import { lunesDe } from "@/lib/school-runs/week";
import { localDateKey } from "@/lib/operations/day-board";
import { specialTripsPath, specialTripsViewHref, type SpecialTripsView } from "./view";

/**
 * Semana · Día · Listado: el selector común de los módulos de servicios (24-nov), en el mismo lugar
 * que en Servicio público y Concesiones. La semana y el listado conservan los filtros.
 */
export function SpecialTripsViewTabs({ active, fecha }: { active: SpecialTripsView | "dia" | "mes"; fecha?: string }) {
  const params = useSearchParams();
  const get = (key: string) => params.get(key);
  const today = localDateKey(new Date());
  const week = calendarWeekStart(get("semana"));
  const listMonth = active === "listado" && rangoMes(get("mes") ?? "");
  const date = fecha ?? (listMonth ? calendarMonth(get("mes"), today).selected
    : week ? weekFocus(week, today, get("fecha")) : today);
  const mes = new URLSearchParams({ mes: date.slice(0, 7), fecha: date });
  for (const key of ["q", "estado", "nave"]) {
    const value = get(key);
    if (value) mes.set(key, value);
  }
  const getWithWeek = (key: string) => key === "semana" ? lunesDe(date) : get(key);
  const semana = specialTripsViewHref("calendario", getWithWeek) + `&fecha=${date}`;
  const dia = `${specialTripsPath}/dia?fecha=${date}`;
  const listado = specialTripsViewHref("listado", getWithWeek) + (active === "mes" ? `&mes=${date.slice(0, 7)}` : "");
  return (
    <SelectorDeVista
      actual={active === "calendario" ? "semana" : active}
      opciones={vistasDeModulo(semana, dia, listado, `${specialTripsPath}/mes?${mes}`)}
    />
  );
}
