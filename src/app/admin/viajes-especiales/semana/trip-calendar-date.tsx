"use client";

import { useSearchParams } from "next/navigation";
import { ChipsDeFiltro } from "@/components/modulo/modulo";
import { specialTripsPath } from "../view";
import { calendarWeekStart } from "@/lib/admin/weekly-calendar";

export function TripCalendarDate({ start }: { start: string }) {
  const week = calendarWeekStart(useSearchParams().get("semana")) ?? start;
  // La semana se elige en la barra del calendario (‹ Anterior · Semana · Siguiente ›); los filtros la conservan.
  return <input key={week} name="semana" type="hidden" defaultValue={week} />;
}

export function TripWeekGrouping({ start, byDriver, filters }: { start: string; byDriver: boolean; filters: string }) {
  const week = calendarWeekStart(useSearchParams().get("semana")) ?? start;
  const query = new URLSearchParams(filters);
  query.set("semana", week);
  const dayHref = `${specialTripsPath}/semana?${query}`;
  return <ChipsDeFiltro etiqueta="Agrupar" actual={byDriver ? "chofer" : "dia"} filtros={[
    { id: "dia", etiqueta: "Por día", href: dayHref },
    { id: "chofer", etiqueta: "Por chofer", href: `${dayHref}&vista=chofer` }
  ]} />;
}
