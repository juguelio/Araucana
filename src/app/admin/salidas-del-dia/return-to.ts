import { isDateKey } from "@/lib/operations/day-board";
import { redirect } from "next/navigation";

/**
 * Las acciones de aeropuerto y Chapelco vuelven a su propia pantalla. Cuando se usan desde
 * «Salidas del día» (issue #174) mandan `volver=tablero` y vuelven al tablero del mismo día.
 * Sólo se acepta ese valor fijo: nunca una URL que venga del formulario.
 */
export const BOARD_RETURN_FIELD = "volver";
export const BOARD_RETURN_VALUE = "tablero";

export function returnsToBoard(formData: FormData) {
  return formData.get(BOARD_RETURN_FIELD) === BOARD_RETURN_VALUE;
}

export function boardHref(dateKey: string, notice?: string, form?: FormData) {
  const query = new URLSearchParams({ date: dateKey });
  const hour = form?.get("hora");
  const day = form?.get("date");
  if (form?.get("vista") === "mapa" && typeof day === "string" && isDateKey(day)) {
    query.set("date", day);
    query.set("vista", "mapa");
    if (typeof hour === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(hour)) query.set("hora", hour);
  }
  if (notice) query.set("notice", notice);
  return `/admin/salidas-del-dia?${query.toString()}`;
}

export function redirectToBoard(dateKey: string, notice: string, form?: FormData): never {
  redirect(boardHref(dateKey, notice, form));
}
