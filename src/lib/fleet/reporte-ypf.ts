import JSZip from "jszip";
import { patenteNormalizada } from "./consumos";

/**
 * Lector del reporte de consumos de YPF Ruta (el `.xlsx` que manda el cliente todos los meses).
 *
 * No usa ExcelJS: el archivo que exporta YPF viene con celdas **sin referencia** (`<c t="str">`, sin
 * `r="A2"`) y ExcelJS revienta con «Cannot read properties of undefined (reading 'col')». Acá se lee
 * el XML del zip directo, que es lo que hace falta y nada más.
 *
 * Las columnas se mapean **por nombre de encabezado**, no por posición: YPF cambia el orden y agrega
 * columnas entre exportaciones. Si falta una columna imprescindible se avisa cuál.
 */

export type FilaDeReporte = {
  occurredAt: Date;
  plate: string;
  station: string | null;
  locality: string | null;
  product: string | null;
  liters: number;
  amountArs: number;
  odometerKm: number | null;
  driverName: string | null;
  driverDoc: string | null;
  invoice: string | null;
  cardNumber: string | null;
};

/** Encabezados del reporte que nos importan, con los alias que han usado otras exportaciones. */
const COLUMNAS: Record<string, string> = {
  FECHA: "fecha",
  ESTABLECIMIENTO: "establecimiento",
  LOCALIDAD: "localidad",
  PRODUCTO: "producto",
  "LITROS UNIDADES": "litros",
  LITROS: "litros",
  "IMP TOT PVP ESTABLECIMIENTO": "importe",
  "IMPORTE TOTAL": "importe",
  ODOMETRO: "odometro",
  "ODÓMETRO": "odometro",
  CONDUCTOR: "conductor",
  "NRO IDENTIFICACION CONDUCTOR": "documento",
  FACTURA: "factura",
  TARJETA: "tarjeta",
  "IDENTIFICACION TARJETA": "identificacion"
};

const IMPRESCINDIBLES = ["fecha", "identificacion", "litros"] as const;

export class ReporteInvalido extends Error {}

const entidades: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };

function decodificar(texto: string): string {
  return texto.replace(/&(amp|lt|gt|quot|apos);/g, (m) => entidades[m] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function textoDe(xml: string): string {
  // Un <si> puede venir partido en varios <t> (formatos distintos en la misma celda).
  return [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodificar(m[1])).join("");
}

/** Celdas de una fila: `{ columna, valor }`, respetando `r="B2"` cuando viene y el orden cuando no. */
function celdasDe(filaXml: string, compartidos: string[]): Map<number, unknown> {
  const celdas = new Map<number, unknown>();
  let posicion = 0;
  for (const [, attrs, cuerpo] of filaXml.matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
    const referencia = /r="([A-Z]+)\d+"/.exec(attrs)?.[1];
    if (referencia) {
      // A=1, Z=26, AA=27
      posicion = [...referencia].reduce((total, letra) => total * 26 + (letra.charCodeAt(0) - 64), 0);
    } else {
      posicion += 1;
    }
    const tipo = /t="([^"]+)"/.exec(attrs)?.[1];
    const valor = /<v>([\s\S]*?)<\/v>/.exec(cuerpo)?.[1];
    if (tipo === "s") {
      const indice = Number(valor);
      celdas.set(posicion, Number.isFinite(indice) ? (compartidos[indice] ?? null) : null);
    } else if (tipo === "inlineStr") {
      celdas.set(posicion, textoDe(cuerpo));
    } else if (tipo === "str" || tipo === "e") {
      celdas.set(posicion, valor === undefined ? null : decodificar(valor));
    } else if (valor !== undefined && valor !== "") {
      const numero = Number(valor);
      celdas.set(posicion, Number.isFinite(numero) ? numero : decodificar(valor));
    } else {
      celdas.set(posicion, null);
    }
  }
  return celdas;
}

/** «30/11/2026 19:15:37» y «30/11/2026 7:52:37» vienen los dos en el mismo archivo. */
export function fechaDelReporte(valor: unknown): Date | null {
  if (valor instanceof Date) return valor;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(valor ?? "").trim());
  if (!m) return null;
  const [, d, mes, anio, hh = "0", mm = "0", ss = "0"] = m;
  // La hora del reporte es de Argentina (UTC-3), no UTC.
  return new Date(`${anio}-${mes.padStart(2, "0")}-${d.padStart(2, "0")}T${hh.padStart(2, "0")}:${mm}:${ss}-03:00`);
}

function numero(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  const crudo = String(valor).replace(/[^\d,.-]/g, "");
  // Formato argentino: con coma, el punto es de miles («1.234,56» → 1234.56). Sin coma, un punto
  // cada tres dígitos también es miles («80.000» → 80000); cualquier otro punto es decimal.
  const normalizado = crudo.includes(",")
    ? crudo.replace(/\./g, "").replace(",", ".")
    : /^\d{1,3}(\.\d{3})+$/.test(crudo)
      ? crudo.replace(/\./g, "")
      : crudo;
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : null;
}

function limpio(valor: unknown): string | null {
  const t = valor === null || valor === undefined ? "" : String(valor).trim();
  return t === "" ? null : t;
}

export async function leerReporteYpf(archivo: ArrayBuffer | Buffer | Uint8Array): Promise<FilaDeReporte[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(archivo as ArrayBuffer);
  } catch {
    throw new ReporteInvalido("El archivo no es un Excel (.xlsx) válido.");
  }

  const hoja = zip.file(/^xl\/worksheets\/sheet1?\.xml$/)[0] ?? zip.file(/^xl\/worksheets\/.*\.xml$/)[0];
  if (!hoja) throw new ReporteInvalido("El archivo no tiene ninguna hoja de cálculo.");
  const compartidosXml = zip.file("xl/sharedStrings.xml");
  const compartidos = compartidosXml ? [...(await compartidosXml.async("string")).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDe(m[1])) : [];
  const filasXml = [...(await hoja.async("string")).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((m) => m[1]);
  if (filasXml.length < 2) throw new ReporteInvalido("El reporte no tiene filas de datos.");

  const encabezado = celdasDe(filasXml[0], compartidos);
  const indice = new Map<string, number>();
  for (const [posicion, valor] of encabezado) {
    const nombre = String(valor ?? "").trim().toUpperCase();
    const clave = COLUMNAS[nombre];
    if (clave) indice.set(clave, posicion);
  }
  const faltantes = IMPRESCINDIBLES.filter((c) => !indice.has(c)).map((c) => Object.keys(COLUMNAS).find((k) => COLUMNAS[k] === c) ?? c);
  if (faltantes.length) throw new ReporteInvalido(`Al reporte le faltan columnas: ${faltantes.join(", ")}.`);

  const filas: FilaDeReporte[] = [];
  for (const filaXml of filasXml.slice(1)) {
    const celdas = celdasDe(filaXml, compartidos);
    const de = (clave: string) => (indice.has(clave) ? celdas.get(indice.get(clave) as number) : null);
    const cuando = fechaDelReporte(de("fecha"));
    const patente = limpio(de("identificacion"));
    const litros = numero(de("litros"));
    if (!cuando || !patente || !litros) continue; // totales y filas de relleno
    const odometro = numero(de("odometro"));
    filas.push({
      occurredAt: cuando,
      plate: patenteNormalizada(patente),
      station: limpio(de("establecimiento")),
      locality: limpio(de("localidad")),
      product: limpio(de("producto")),
      liters: litros,
      amountArs: numero(de("importe")) ?? 0,
      odometerKm: odometro && odometro > 0 ? Math.round(odometro) : null,
      driverName: limpio(de("conductor")),
      driverDoc: limpio(de("documento")),
      invoice: limpio(de("factura")),
      cardNumber: limpio(de("tarjeta"))
    });
  }

  if (filas.length === 0) throw new ReporteInvalido("El reporte no tiene ninguna carga con fecha, patente y litros.");
  return filas;
}
