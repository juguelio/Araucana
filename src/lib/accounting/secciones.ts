/**
 * Contabilidad por secciones (26-nov). La página era una sola tira de 5.600 px: ingresos, sueldos,
 * categorías y egresos uno abajo del otro. Ahora hay un selector Resumen · Ingresos · Sueldos ·
 * Egresos (el mismo `SelectorDeVista` de los módulos) y se muestra una sección por vez.
 *
 * Los enlaces viejos siguen andando: si la URL no dice `seccion` pero trae parámetros de una tabla
 * (por ejemplo `?gasto=combustible` o `?pageSueldos=2`), se abre esa sección.
 */

export const SECCIONES = ["resumen", "dia", "ingresos", "sueldos", "egresos", "concesiones", "viajes"] as const;
export type Seccion = (typeof SECCIONES)[number];

export const ETIQUETA_SECCION: Record<Seccion, string> = {
  resumen: "Resumen",
  // El día: lo que entró y lo que salió con fecha de hoy, para no esperar al cierre del mes (6-dic).
  dia: "Día",
  ingresos: "Ingresos",
  sueldos: "Sueldos",
  egresos: "Egresos",
  // Los recorridos que se hacen todos los días —escuelas, personal del aeropuerto— con quién los
  // cubre y qué falta asignar (9-dic). Es el detalle que se mira antes de facturar un contrato.
  concesiones: "Concesiones",
  // Lo que factura y debe cada cliente corporativo en viajes especiales (5-dic): es plata de la
  // empresa, así que vive acá y no en Clientes, donde entra la secretaría.
  viajes: "Viajes especiales"
};

/** Los parámetros propios de cada tabla (los que agregó #461 y los de egresos de #192). */
const PARAMETROS: Record<Exclude<Seccion, "resumen">, readonly string[]> = {
  dia: ["fecha"],
  ingresos: ["vista", "semana", "dia", "desde", "hasta", "qIngresos", "driverId", "pageIngresos", "ordenIngresos", "dirIngresos", "colsIngresos"],
  sueldos: ["qSueldos", "rolSueldo", "estadoSueldo", "pageSueldos", "ordenSueldos", "dirSueldos", "colsSueldos"],
  egresos: ["gasto", "orden", "dir", "page"],
  concesiones: [],
  viajes: ["anio", "q", "orden", "cliente"]
};

type Params = Record<string, string | string[] | undefined>;

export function seccionDeContabilidad(params: Params): Seccion {
  const pedida = typeof params.seccion === "string" ? params.seccion : undefined;
  // «Recurrentes» dejó de ser una pestaña (11-dic): son los mismos egresos agrupados por proveedor, y
  // ahora es un filtro de Egresos. Los links viejos abren Egresos en esa vista.
  if (pedida === "recurrentes") return "egresos";
  if (pedida && (SECCIONES as readonly string[]).includes(pedida)) return pedida as Seccion;
  for (const seccion of ["dia", "ingresos", "sueldos", "egresos", "viajes"] as const) {
    if (PARAMETROS[seccion].some((clave) => params[clave])) return seccion;
  }
  return "resumen";
}

/**
 * El código de reserva para una tabla: «ARC-2611-8765E2ECE39A6A8712F1546B8CE7FFB0» → «ARC-2611-8765E2».
 * Los códigos cortos («ARC-DEMO12») quedan iguales. El completo va en el `title` y la búsqueda lo usa
 * entero, así que se puede pegar el código largo en «Buscar».
 */
export function codigoCorto(code: string) {
  const partes = code.split("-");
  const ultima = partes.at(-1) ?? "";
  if (partes.length < 2 || ultima.length <= 8) return code;
  return [...partes.slice(0, -1), ultima.slice(0, 6)].join("-");
}

/** «San Martín de los Andes» → «San Martín», «Aeropuerto Chapelco» → «Aerop. Chapelco». */
export function lugarCorto(lugar: string) {
  return lugar.trim().replace(/\s+de\s+los\s+Andes$/i, "").replace(/^Aeropuerto\s+/i, "Aerop. ");
}

/** La ruta en un renglón: «San Martín → Villa Traful». */
export function rutaCorta(desde: string, hasta: string) {
  return `${lugarCorto(desde)} → ${lugarCorto(hasta)}`;
}
