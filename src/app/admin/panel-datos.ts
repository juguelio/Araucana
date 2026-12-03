/**
 * Lo que el Panel comparte entre el servidor y el navegador: vistas, áreas, enlaces y horas.
 * Viene de la maqueta del Panel (Codex, 1-dic), sin los datos de prueba.
 */
import { fechaUTC, sumarDias } from "@/lib/school-runs/week";
import { normalizarBusqueda } from "@/lib/booking/normalizar-busqueda";
import { ETIQUETA_AREA_JORNADA, type AreaJornada } from "@/lib/operations/jornada";

export type Vista = "dia" | "semana" | "mes";
export type Recursos = "naves" | "choferes";
export type Agrupacion = Recursos | "servicios";

/** En el orden de los chips. Excursiones no ocupa naves (sus salidas no tienen unidad), así que no está. */
export const AREAS_DEL_PANEL: AreaJornada[] = ["aeropuerto", "rutas", "especiales", "chapelco", "concesiones"];
export const ETIQUETA_AREA = ETIQUETA_AREA_JORNADA;
export const esArea = (valor: unknown): valor is AreaJornada => typeof valor === "string" && (AREAS_DEL_PANEL as string[]).includes(valor);

/** Una URL sin áreas muestra toda la operación. También admite los enlaces históricos de una sola área. */
export function leerAreas(raw: string | string[] | undefined): AreaJornada[] {
  const valores = (Array.isArray(raw) ? raw : [raw ?? ""]).flatMap((valor) => valor.split(","));
  // `todos` es «sin filtro» dicho en voz alta, que es lo que escribe el botón «Todos».
  if (valores.some((valor) => valor === "todos" || valor === "todas")) return [];
  const areas = AREAS_DEL_PANEL.filter((area) => valores.includes(area));
  return areas.length === AREAS_DEL_PANEL.length ? [] : areas;
}

/**
 * Con qué área abre el Panel si la URL no dice nada (3-dic): **Aeropuerto**, que es la que se mueve
 * sola —el vuelo se atrasa y la ventana de la combi cambia— y la que mira Valen a la mañana.
 * «Todas» sigue estando a un click.
 */
export function areasPorDefecto(): AreaJornada[] {
  return ["aeropuerto"];
}

export function alternarArea(areas: AreaJornada[], area: AreaJornada) {
  return leerAreas(areas.includes(area) ? areas.filter((a) => a !== area) : [...areas, area]);
}

export function parametrosPanel(dia: string, vista: Vista, area?: AreaJornada[] | AreaJornada, recursos?: Agrupacion, busqueda?: string, pagina = 1) {
  const clave = vista === "mes" ? "month" : vista === "semana" ? "semana" : "date";
  const params = new URLSearchParams({ vista, [clave]: vista === "mes" ? dia.slice(0, 7) : dia });
  if (vista === "mes" && !dia.endsWith("-01")) params.set("date", dia);
  const filtro = Array.isArray(area) ? area.join(",") : area;
  // Sin esto «Todos» no funcionaba: al no mandar `area` en la URL, el servidor aplicaba el
  // default (Aeropuerto) y el botón parecía muerto. `area=todos` es explícito y compartible.
  if (area !== undefined) params.set("area", filtro || "todos");
  if (recursos && recursos !== "naves") params.set("recursos", recursos);
  if (busqueda) params.set("q", busqueda);
  if (vista === "dia" && pagina > 1) params.set("page", String(pagina));
  return params;
}

export function hrefPanel(dia: string, vista: Vista, area?: AreaJornada[] | AreaJornada, recursos?: Agrupacion, busqueda?: string, pagina = 1) {
  return `/admin?${parametrosPanel(dia, vista, area, recursos, busqueda, pagina)}`;
}

export type NaveBuscable = { id: string; name: string; internalNumber?: string | null; licensePlate?: string | null };

/** Naves (por nombre, interno o patente) y choferes que coinciden con todas las palabras buscadas. */
export function buscarRecursos(busqueda: string, naves: readonly NaveBuscable[], choferes: readonly { id: string; label: string }[]) {
  const terminos = normalizarBusqueda(busqueda).split(/\s+/).filter(Boolean);
  const coincide = (texto: string) => {
    const normalizado = normalizarBusqueda(texto);
    return terminos.every((termino) => normalizado.includes(termino));
  };
  return {
    naves: new Set(naves.filter((nave) => coincide([nave.name, nave.internalNumber, nave.licensePlate].filter(Boolean).join(" "))).map((nave) => nave.id)),
    choferes: new Set(choferes.filter((chofer) => coincide(chofer.label)).map((chofer) => chofer.id))
  };
}

export function mesVecino(dia: string, delta: number) {
  const fecha = fechaUTC(dia.slice(0, 7) + "-01")!;
  fecha.setUTCMonth(fecha.getUTCMonth() + delta);
  return fecha.toISOString().slice(0, 10);
}

export function diasDelMes(dia: string) {
  const primero = dia.slice(0, 7) + "-01";
  const final = mesVecino(primero, 1);
  const cantidad = (+fechaUTC(final)! - +fechaUTC(primero)!) / 86_400_000;
  return Array.from({ length: cantidad }, (_, index) => sumarDias(primero, index));
}

const dosCifras = (numero: number) => String(numero).padStart(2, "0");
export const hora = (minutos: number) => `${dosCifras(Math.floor(minutos / 60))}:${dosCifras(Math.round(minutos % 60))}`;

/** Una hora del plan (minutos desde las 00:00 del día): «16:40», o «02/12 11:35» si es otro día. */
export function horaPlan(dia: string, minutos: number) {
  const salto = Math.floor(minutos / 1440);
  const horaLocal = hora(minutos - salto * 1440);
  return salto ? `${sumarDias(dia, salto).slice(5).split("-").reverse().join("/")} ${horaLocal}` : horaLocal;
}

/** Hoy en Argentina (YYYY-MM-DD) y los minutos desde las 00:00. */
export function ahoraEnArgentina(instante: number) {
  const local = new Date(instante - 3 * 3_600_000);
  return { dia: local.toISOString().slice(0, 10), minutos: local.getUTCHours() * 60 + local.getUTCMinutes() };
}
