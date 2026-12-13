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

export function boardHref(dateKey: string, notice?: string, form?: FormData): string {
  const target = form?.get("fleetReturn");
  if (typeof target === "string" && (/^\/admin(?:\?|$)/.test(target) || /^\/admin\/(?:aeropuerto(?:\/rutas)?|reservas\/[\w-]+|rutas\/[\w-]+\/salidas(?:\/[\w-]+(?:\/editar)?)?|servicio-publico(?:\/mes)?|naves(?:\/en-vivo)?|choferes(?:\/[\w-]+\/actividad)?|viajes-especiales(?:\/(?:dia|semana|mes))?|chapelco|salidas-del-dia)(?:\?|$)/.test(target))) {
    const url = new URL(target, "https://araucana.local");
    if (notice && Array.from(url.searchParams.values()).includes(notice)) url.searchParams.set("guardado", Date.now().toString(36));
    if (notice) url.searchParams.set(/^\/admin\/(?:servicio-publico|naves)/.test(url.pathname) ? "ok" : "notice", notice);
    return url.pathname + url.search + url.hash;
  }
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
