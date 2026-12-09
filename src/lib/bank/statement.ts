import { createHash } from "node:crypto";

/**
 * Lectura de extractos bancarios: OFX (lo que exporta el homebanking) y CSV (lo que manda el banco
 * o arma el contador).
 *
 * Todo lo de acá es puro y sin base: entra el texto del archivo y sale la lista de movimientos.
 * La identidad de cada movimiento (`externalId`) es lo que permite reimportar el mismo extracto
 * sin duplicar filas, así que se arma con el FITID del banco cuando existe y, si no, con un hash
 * estable de fecha + importe + detalle.
 */

export type MovimientoDelBanco = {
  /** Identidad en el banco. Único por extracto y estable entre importaciones. */
  externalId: string;
  postedAt: Date;
  /** Centavos. Positivo = entró plata; negativo = salió. */
  amountCents: number;
  currency: string;
  description: string;
  /** Código de reserva o código corto que aparezca en el detalle. */
  reference: string | null;
  counterparty: string | null;
};

export type Extracto = {
  format: "OFX" | "CSV";
  accountLabel: string | null;
  movements: MovimientoDelBanco[];
};

/** Detecta el formato por el contenido, no por la extensión (el homebanking a veces miente). */
export function detectarFormato(texto: string): "OFX" | "CSV" {
  return /<OFX>|<STMTTRN>/i.test(texto) ? "OFX" : "CSV";
}

/**
 * Convierte un importe escrito por un banco a centavos.
 *
 * Acepta `-45000.00` (OFX), `45.000,00` (es-AR), `1,234.56` (en-US) y `45000`. Cuando aparecen los
 * dos separadores, el último es el decimal; cuando hay uno solo, decide la cantidad de dígitos
 * detrás: uno o dos son centavos, tres son miles.
 */
export function centavosDeImporte(texto: string): number {
  const limpio = texto.replace(/[^\d.,-]/g, "").trim();
  if (!limpio) return 0;
  const signo = limpio.startsWith("-") ? -1 : 1;
  const cuerpo = limpio.replace(/^[+-]/, "");
  const ultimaComa = cuerpo.lastIndexOf(",");
  const ultimoPunto = cuerpo.lastIndexOf(".");

  let normalizado: string;
  if (ultimaComa >= 0 && ultimoPunto >= 0) {
    const decimal = ultimaComa > ultimoPunto ? "," : ".";
    const miles = decimal === "," ? "." : ",";
    normalizado = cuerpo.split(miles).join("").replace(decimal, ".");
  } else if (ultimaComa >= 0) {
    const digitos = cuerpo.length - ultimaComa - 1;
    normalizado = digitos <= 2 ? cuerpo.replace(",", ".") : cuerpo.split(",").join("");
  } else if (ultimoPunto >= 0) {
    const digitos = cuerpo.length - ultimoPunto - 1;
    normalizado = digitos <= 2 ? cuerpo : cuerpo.split(".").join("");
  } else {
    normalizado = cuerpo;
  }

  return signo * Math.round(Number(normalizado) * 100);
}

/** Fecha del extracto. Acepta `20261105`, `20261105120000`, `05/11/2026` y `2026-11-05`. */
export function fechaDelExtracto(texto: string): Date | null {
  const valor = texto.trim();
  let m = /^(\d{4})(\d{2})(\d{2})/.exec(valor);
  if (m) {
    const [, y, mes, d] = m;
    const hora = /^\d{8}(\d{2})(\d{2})/.exec(valor);
    return new Date(Number(y), Number(mes) - 1, Number(d), hora ? Number(hora[1]) : 12, hora ? Number(hora[2]) : 0);
  }
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(valor);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12, 0);
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0);
  return null;
}

const CODIGO_DE_RESERVA = /ARC-[A-Z0-9]{4,}(?:-[A-Z0-9]+)*/i;
const CODIGO_CORTO = /(?:^|[^A-Z0-9])([A-Z]{4}\d{2})(?![A-Z0-9])/;

/**
 * Busca en el detalle el código con el que el pasajero identificó su pago. Primero el código largo
 * (`ARC-2612-AAAA0001`), después el corto (`AAAA01`, el que se dicta por teléfono).
 */
export function referenciaEnElDetalle(detalle: string): string | null {
  const largo = CODIGO_DE_RESERVA.exec(detalle);
  if (largo) return largo[0].toUpperCase();
  const corto = CODIGO_CORTO.exec(detalle.toUpperCase());
  return corto ? corto[1] : null;
}

function hash(partes: (string | number)[]): string {
  return createHash("sha1").update(partes.join("|")).digest("hex").slice(0, 24);
}

function limpiarDescripcion(texto: string): string {
  return texto.replace(/\s+/g, " ").trim();
}

/**
 * OFX 1.x (SGML) como lo exporta el homebanking argentino: bloques `<STMTTRN>` con `DTPOSTED`,
 * `TRNAMT`, `FITID` y `MEMO`/`NAME`. No se valida el archivo entero: alcanza con leer los bloques.
 */
export function leerOfx(texto: string): Extracto {
  const accountLabel = /<ACCTID>([^<\r\n]+)/i.exec(texto)?.[1]?.trim() ?? null;
  const currency = /<CURDEF>([^<\r\n]+)/i.exec(texto)?.[1]?.trim() ?? "ARS";
  const movements: MovimientoDelBanco[] = [];

  for (const bloque of texto.matchAll(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi)) {
    const cuerpo = bloque[1];
    const tag = (nombre: string) => new RegExp(`<${nombre}>([^<\r\n]*)`, "i").exec(cuerpo)?.[1]?.trim() ?? "";
    const fecha = fechaDelExtracto(tag("DTPOSTED"));
    const importe = centavosDeImporte(tag("TRNAMT"));
    if (!fecha || importe === 0) continue;
    const detalle = limpiarDescripcion([tag("NAME"), tag("MEMO")].filter(Boolean).join(" · "));
    const fitid = tag("FITID");
    movements.push({
      externalId: fitid ? `ofx:${fitid}` : `ofx:${hash([fecha.toISOString().slice(0, 10), importe, detalle])}`,
      postedAt: fecha,
      amountCents: importe,
      currency,
      description: detalle || "(sin detalle)",
      reference: referenciaEnElDetalle(detalle),
      counterparty: tag("NAME") || null
    });
  }

  return { format: "OFX", accountLabel, movements };
}

const COLUMNAS = {
  fecha: ["fecha", "date", "fecha valor", "f. valor", "fecha operacion", "fecha operación"],
  importe: ["importe", "monto", "amount", "valor"],
  debito: ["debito", "débito", "debe", "cargo"],
  credito: ["credito", "crédito", "haber", "abono"],
  detalle: ["detalle", "descripcion", "descripción", "concepto", "movimiento", "referencia", "memo"],
  contraparte: ["contraparte", "beneficiario", "ordenante", "cuit", "cbu", "origen", "destino"],
  moneda: ["moneda", "currency"]
} as const;

function partirFila(linea: string, separador: string): string[] {
  const celdas: string[] = [];
  let actual = "";
  let entreComillas = false;
  for (let i = 0; i < linea.length; i += 1) {
    const c = linea[i];
    if (c === '"') {
      if (entreComillas && linea[i + 1] === '"') {
        actual += '"';
        i += 1;
      } else {
        entreComillas = !entreComillas;
      }
    } else if (c === separador && !entreComillas) {
      celdas.push(actual);
      actual = "";
    } else {
      actual += c;
    }
  }
  celdas.push(actual);
  return celdas.map((c) => c.trim());
}

function indiceDe(encabezados: string[], nombres: readonly string[]): number {
  return encabezados.findIndex((h) => nombres.includes(h.toLowerCase().trim()));
}

/**
 * CSV con encabezado. Reconoce las columnas por nombre (fecha/importe o débito-crédito separados,
 * detalle/concepto, contraparte). Los bancos que exportan sin encabezado no entran acá a propósito:
 * adivinar columnas termina en importes mal leídos.
 */
export function leerCsv(texto: string): Extracto {
  const lineas = texto.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lineas.length === 0) return { format: "CSV", accountLabel: null, movements: [] };

  const separador = [",", ";", "\t"].sort((a, b) => lineas[0].split(b).length - lineas[0].split(a).length)[0];
  const encabezados = partirFila(lineas[0], separador);
  const iFecha = indiceDe(encabezados, COLUMNAS.fecha);
  const iImporte = indiceDe(encabezados, COLUMNAS.importe);
  const iDebito = indiceDe(encabezados, COLUMNAS.debito);
  const iCredito = indiceDe(encabezados, COLUMNAS.credito);
  const iDetalle = indiceDe(encabezados, COLUMNAS.detalle);
  const iContraparte = indiceDe(encabezados, COLUMNAS.contraparte);
  const iMoneda = indiceDe(encabezados, COLUMNAS.moneda);

  if (iFecha < 0 || (iImporte < 0 && iDebito < 0 && iCredito < 0)) {
    throw new Error("No encontramos las columnas de fecha e importe en el CSV.");
  }

  const movements: MovimientoDelBanco[] = [];
  for (const linea of lineas.slice(1)) {
    const celdas = partirFila(linea, separador);
    const fecha = fechaDelExtracto(celdas[iFecha] ?? "");
    if (!fecha) continue;

    let importe = 0;
    if (iImporte >= 0 && celdas[iImporte]) importe = centavosDeImporte(celdas[iImporte]);
    else {
      const debito = iDebito >= 0 ? centavosDeImporte(celdas[iDebito] ?? "") : 0;
      const credito = iCredito >= 0 ? centavosDeImporte(celdas[iCredito] ?? "") : 0;
      importe = credito !== 0 ? Math.abs(credito) : -Math.abs(debito);
    }
    if (importe === 0) continue;

    const detalle = limpiarDescripcion(
      [iDetalle >= 0 ? celdas[iDetalle] : "", iContraparte >= 0 ? celdas[iContraparte] : ""].filter(Boolean).join(" · ")
    );
    movements.push({
      externalId: `csv:${hash([fecha.toISOString().slice(0, 10), importe, detalle])}`,
      postedAt: fecha,
      amountCents: importe,
      currency: (iMoneda >= 0 ? celdas[iMoneda] : "")?.toUpperCase() === "USD" ? "USD" : "ARS",
      description: detalle || "(sin detalle)",
      reference: referenciaEnElDetalle(detalle),
      counterparty: iContraparte >= 0 ? celdas[iContraparte] || null : null
    });
  }

  return { format: "CSV", accountLabel: null, movements };
}

/** Lee el archivo completo y devuelve el extracto con el formato que corresponda. */
export function leerExtracto(texto: string): Extracto {
  if (!texto.trim()) throw new Error("El archivo está vacío.");
  return detectarFormato(texto) === "OFX" ? leerOfx(texto) : leerCsv(texto);
}
