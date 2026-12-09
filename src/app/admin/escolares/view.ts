import { readListPeriod } from "@/lib/admin/list-period";
import { leerFiltroDelDia, type EstadoDelServicio } from "@/lib/school-runs/dia";
import { leerTipoDeConcesion } from "@/lib/school-runs/kinds";
import { leerSemana } from "@/lib/school-runs/week";

export const base = "/admin/escolares";
export const monthPath = base + "/mes";
export const statuses = {
  listo: "Listo", falta: "Falta asignar", revisar: "Revisar", choque: "Choque"
} satisfies Record<EstadoDelServicio, string>;

export type SchoolParams = Record<string, string | string[] | undefined>;
export function schoolFilters(params: SchoolParams) {
  const value = (key: string) => typeof params[key] === "string" ? params[key].trim() : "";
  const status = value("filtro");
  return {
    vista: readListPeriod(value("vista")),
    tipo: leerTipoDeConcesion(value("tipo")),
    fecha: leerSemana(value("fecha")),
    q: value("q"),
    filtro: status === "listo" ? "listo" as const : leerFiltroDelDia(status),
    agrupar: value("agrupar") === "chofer" || value("vista") === "chofer" ? "chofer" : "",
    pagina: Math.max(1, Number.parseInt(value("pagina"), 10) || 1),
    referencia: leerSemana(value("referencia")) ?? leerSemana(value("semana"))
  };
}
export type SchoolFilters = ReturnType<typeof schoolFilters>;

export function schoolQuery(filters: SchoolFilters, changes: Partial<SchoolFilters> = {}) {
  const { vista, fecha, tipo, q, filtro, agrupar, pagina, referencia } = { ...filters, ...changes };
  const query = new URLSearchParams();
  if (vista !== "todos") query.set("vista", vista);
  if (fecha) query.set("fecha", fecha);
  if (tipo) query.set("tipo", tipo);
  if (agrupar) query.set("agrupar", agrupar);
  if (q) query.set("q", q);
  if (filtro !== "todos") query.set("filtro", filtro);
  if (pagina > 1) query.set("pagina", String(pagina));
  if (referencia && !fecha) query.set("referencia", referencia);
  return query;
}

export function schoolHref(filters: SchoolFilters, changes: Partial<SchoolFilters> = {}, month?: string) {
  const query = schoolQuery(filters, month ? { ...changes, vista: "todos", fecha: null, referencia: null, pagina: 1 } : changes);
  if (month) {
    query.set("mes", month);
    if (filters.fecha?.startsWith(month)) query.set("fecha", filters.fecha);
  }
  return (month ? monthPath : base) + (query.size ? "?" + query : "");
}
