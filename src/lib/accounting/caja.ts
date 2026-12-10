import { EXPENSE_METHODS, type AccountingExpenseRecord, type AccountingIncomeItem } from "./types";

/**
 * Arqueo de caja por medio de pago.
 *
 * La idea es la misma que hace una fintech con el saldo de una cuenta: el número que importa no es
 * "cuánto facturé", es "cuánta plata entró y salió por cada medio". Acá no hay cuentas bancarias
 * (todavía): el medio de pago es la unidad mínima y alcanza para cerrar el día en la oficina.
 *
 * Reglas duras, todas verificadas en `caja.test.ts`:
 * - Un egreso anulado no suma nunca, ni en ingresos ni en egresos.
 * - Nunca se suma una moneda con otra: la clave del agrupamiento es medio + moneda.
 * - Un cobro sin medio registrado no se descarta ni se adivina: cae en "Sin medio registrado",
 *   que es justamente la fila que hay que ir a completar.
 */

/** Fila de un cobro/egreso que no tiene medio de pago cargado. */
export const SIN_MEDIO = "SIN_ESPECIFICAR";

export const MEDIO_LABELS: Record<string, string> = {
  CASH: "Efectivo",
  TRANSFER: "Transferencia",
  CARD: "Tarjeta",
  OTHER: "Otro",
  [SIN_MEDIO]: "Sin medio registrado"
};

/** Orden de lectura del arqueo: primero la plata física, al final lo que falta completar. */
const ORDEN_DE_MEDIOS = ["CASH", "TRANSFER", "CARD", "OTHER", SIN_MEDIO];

export type FilaDeCaja = {
  medio: string;
  label: string;
  currency: string;
  ingresosCents: number;
  egresosCents: number;
  saldoCents: number;
  /** Cuántos movimientos hay detrás del número: un saldo sin respaldo no se puede auditar. */
  movimientos: number;
};

type IngresoParaCaja = Pick<AccountingIncomeItem, "amountCents" | "currency" | "source" | "paymentStatus"> & {
  method?: string | null;
};

type EgresoParaCaja = Pick<AccountingExpenseRecord, "amountCents" | "currency"> & {
  method?: string | null;
  voidedAt?: Date | null;
};

/**
 * Cómo se escribe cada medio en los datos que ya existen.
 *
 * Los egresos usan códigos (`CASH`, `TRANSFER`…) pero los **cobros** guardan texto libre desde antes
 * de que existiera un catálogo: en producción hoy conviven `transferencia`, `Transferencia`,
 * `TRANSFERENCIA`, `efectivo`, `Efectivo`, `efect`, `tarjeta`, `Tarjeta`, `tarjeta debito`,
 * `Tarjeta de credito` y `voucher`. Sin este mapa, todos esos cobros caían en «sin medio» y el
 * arqueo mostraba cero ingresos por medio.
 */
const ALIAS_DE_MEDIO: Record<string, string> = {
  EFECTIVO: "CASH",
  EFECT: "CASH",
  EF: "CASH",
  TRANSFERENCIA: "TRANSFER",
  TRANSFER: "TRANSFER",
  TRANSF: "TRANSFER",
  TR: "TRANSFER",
  TARJETA: "CARD",
  TJ: "CARD",
  "TARJETA DEBITO": "CARD",
  "TARJETA CREDITO": "CARD",
  "TARJETA DE CREDITO": "CARD",
  "TARJETA DE DEBITO": "CARD",
  VOUCHER: "OTHER",
  OTRO: "OTHER"
};

/**
 * Normaliza el medio escrito a mano: acentos, mayúsculas y variantes caen en la misma fila.
 * Lo que no se reconoce **no se adivina**: va a «sin medio», que es la fila a completar.
 */
export function normalizarMedio(method?: string | null): string {
  const medio = (method ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");
  if (!medio) return SIN_MEDIO;
  if ((EXPENSE_METHODS as readonly string[]).includes(medio)) return medio;
  return ALIAS_DE_MEDIO[medio] ?? SIN_MEDIO;
}

function etiquetaDeMedio(medio: string) {
  return MEDIO_LABELS[medio] ?? medio;
}

function ordenarMedio(a: string, b: string) {
  const indiceA = ORDEN_DE_MEDIOS.indexOf(a);
  const indiceB = ORDEN_DE_MEDIOS.indexOf(b);
  const posicionA = indiceA === -1 ? ORDEN_DE_MEDIOS.length : indiceA;
  const posicionB = indiceB === -1 ? ORDEN_DE_MEDIOS.length : indiceB;

  if (posicionA !== posicionB) return posicionA - posicionB;
  return a.localeCompare(b, "es");
}

export function arqueoPorMedio(
  ingresos: readonly IngresoParaCaja[],
  egresos: readonly EgresoParaCaja[]
): FilaDeCaja[] {
  const filas = new Map<string, FilaDeCaja>();

  const fila = (medio: string, currency: string) => {
    const moneda = currency || "ARS";
    const clave = `${medio}\u001f${moneda}`;
    const actual = filas.get(clave);

    if (actual) return actual;

    const nueva: FilaDeCaja = {
      medio,
      label: etiquetaDeMedio(medio),
      currency: moneda,
      ingresosCents: 0,
      egresosCents: 0,
      saldoCents: 0,
      movimientos: 0
    };

    filas.set(clave, nueva);
    return nueva;
  };

  for (const ingreso of ingresos) {
    if (ingreso.source === "reservation" && ingreso.paymentStatus !== "APPROVED") continue;
    const actual = fila(normalizarMedio(ingreso.method), ingreso.currency);
    actual.ingresosCents += ingreso.amountCents;
    actual.movimientos += 1;
  }

  for (const egreso of egresos) {
    // Anulado: sigue existiendo para poder verlo, pero no mueve la caja.
    if (egreso.voidedAt) continue;

    const actual = fila(normalizarMedio(egreso.method), egreso.currency);
    actual.egresosCents += egreso.amountCents;
    actual.movimientos += 1;
  }

  return Array.from(filas.values())
    .map((actual) => ({ ...actual, saldoCents: actual.ingresosCents - actual.egresosCents }))
    .sort((a, b) => {
      const porMedio = ordenarMedio(a.medio, b.medio);
      if (porMedio !== 0) return porMedio;
      return a.currency.localeCompare(b.currency, "es");
    });
}

export type TotalDeCaja = {
  currency: string;
  ingresosCents: number;
  egresosCents: number;
  saldoCents: number;
  /** Cobros sin medio cargado: si es > 0, el arqueo está incompleto. */
  movimientosSinMedio: number;
};

export function totalesDeCaja(filas: readonly FilaDeCaja[]): TotalDeCaja[] {
  const totales = new Map<string, TotalDeCaja>();

  for (const fila of filas) {
    const actual = totales.get(fila.currency) ?? {
      currency: fila.currency,
      ingresosCents: 0,
      egresosCents: 0,
      saldoCents: 0,
      movimientosSinMedio: 0
    };

    actual.ingresosCents += fila.ingresosCents;
    actual.egresosCents += fila.egresosCents;
    actual.saldoCents += fila.saldoCents;

    if (fila.medio === SIN_MEDIO) {
      actual.movimientosSinMedio += fila.movimientos;
    }

    totales.set(fila.currency, actual);
  }

  return Array.from(totales.values()).sort((a, b) => a.currency.localeCompare(b.currency, "es"));
}
