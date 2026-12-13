import { readListPeriod } from "@/lib/admin/list-period";
import { terminalDe, TERMINALES, type SalidaDeTerminal } from "@/lib/public-service/board";
import { leerSemana } from "@/lib/school-runs/week";

export const base = "/admin/servicio-publico";
export const monthPath = base + "/mes";
export const statuses = {
  OPEN: "Programadas", DOCUMENTATION: "En documentación", CLOSED: "Cerradas",
  DEPARTED: "Salieron", CANCELLED: "Canceladas"
} as const;

export type PublicParams = Record<string, string | string[] | undefined>;
export function publicFilters(params: PublicParams) {
  const value = (key: string) => typeof params[key] === "string" ? params[key].trim() : "";
  const status = value("estado");
  return {
    vista: readListPeriod(value("vista") === "dia" && !value("fecha") ? "hoy" : value("vista")),
    fecha: leerSemana(value("fecha")),
    referencia: leerSemana(value("referencia")) ?? leerSemana(value("semana")),
    terminal: TERMINALES.find(t => t.clave === value("terminal"))?.clave ?? null,
    estado: Object.hasOwn(statuses, status) || status === "sin-asignar" ? status : "",
    agrupar: value("agrupar") === "chofer" || value("vista") === "chofer" ? "chofer" : "",
    q: value("q").slice(0, 120),
    pagina: Math.max(1, Number.parseInt(value("pagina"), 10) || 1)
  };
}
export type PublicFilters = ReturnType<typeof publicFilters>;

export function publicQuery(filters: PublicFilters, monthly = false) {
  const { vista, fecha, terminal, estado, agrupar, q, pagina, referencia } = filters;
  const query = new URLSearchParams();
  if (!monthly) {
    if (vista !== "todos") query.set("vista", vista);
    if (fecha) query.set("fecha", fecha);
    if (pagina > 1) query.set("pagina", String(pagina));
    if (referencia && !fecha) query.set("referencia", referencia);
  }
  if (terminal) query.set("terminal", terminal);
  if (agrupar) query.set("agrupar", agrupar);
  if (q) query.set("q", q);
  if (estado) query.set("estado", estado);
  return query;
}

export function publicHref(filters: PublicFilters, changes: Partial<PublicFilters> = {}, month?: string) {
  const query = publicQuery({ ...filters, ...changes }, !!month);
  if (month) query.set("mes", month);
  return (month ? monthPath : base) + (query.size ? "?" + query : "");
}

export function scheduleSaleHref(salida: string, desde: string, hacia: string, date: string) {
  return "/admin/reservas/nueva?" + new URLSearchParams({ servicio: "regular", desde, hacia, date, salida });
}

export function departureLinks(row: SalidaDeTerminal, date: string, admin: boolean) {
  const route = "/admin/rutas/" + row.routeId + "/salidas";
  const record = route + "/" + row.id;
  const sheet = record + "/planilla";
  const sale = row.vendible && row.libres > 0 ? scheduleSaleHref(row.id, row.desde, row.hacia, date) : null;
  return { route, record, sheet, sale, href: admin ? record : sheet, detailHref: base + "/" + row.id + "/detalle" };
}

export const departureCount = (n: number) => n + (n === 1 ? " salida" : " salidas");
const shortPlace = (place: string) => TERMINALES.find(t => t.clave === terminalDe(place))?.corto ?? place;
export const shortRoute = (row: SalidaDeTerminal) => shortPlace(row.desde) + " → " + shortPlace(row.hacia);
export const clock = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Salta"
});
