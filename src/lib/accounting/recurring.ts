/**
 * Egresos recurrentes (7-dic): los gastos que vuelven todos los meses —seguros, patente, alquiler,
 * internet, habilitaciones— agrupados por proveedor y categoría, con su serie mes a mes.
 *
 * La pregunta que responde no es «cuánto gasté» sino **«qué me falta cargar este mes»** y **«cuánto
 * viene costando esto»**: sirve para no descubrir en el cierre que el seguro de diciembre nunca se
 * cargó, y para ver si el proveedor aumentó.
 *
 * No hay tabla nueva: se calcula sobre los egresos que ya están. Si mañana el cliente quiere marcar
 * un gasto como «recurrente» a mano, se agrega un campo; hoy alcanza con que se repita.
 */

import { ACCOUNTING_CATEGORY_LABELS } from "./types";
import { money, text, type ExportCell, type ExportSheet } from "./export-rows";

/** «2026-12» → «dic 26» */
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export function etiquetaDeMes(mes: string) {
  const [anio, numero] = mes.split("-");
  const indice = Number(numero) - 1;
  return `${MESES_CORTOS[indice] ?? numero} ${anio.slice(2)}`;
}

/** «2026-12-05T12:00:00Z» → «2026-12». En UTC, igual que todo el módulo contable. */
export function mesDeFecha(fecha: Date) {
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Los meses del rango, del más viejo al más nuevo: `["2025-12", …, "2026-12"]`. */
export function mesesDelRango(desde: Date, hasta: Date) {
  const meses: string[] = [];
  const cursor = new Date(Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth(), 1));
  const fin = new Date(Date.UTC(hasta.getUTCFullYear(), hasta.getUTCMonth(), 1));
  while (cursor <= fin) {
    meses.push(mesDeFecha(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return meses;
}

export type MesDeRecurrente = {
  mes: string;
  label: string;
  cents: number;
  /** Cuántas cargas hubo ese mes (una factura o dos del mismo proveedor). */
  cargas: number;
};

export type EgresoRecurrente = {
  key: string;
  category: string;
  categoryLabel: string;
  /** Vacío cuando el egreso no tiene proveedor (gasoil del reporte de YPF, por ejemplo). */
  vendor: string;
  currency: string;
  /** Meses del rango en los que apareció. */
  mesesConGasto: number;
  mesesDelRango: number;
  /** Promedio por mes **con gasto** (no sobre los meses vacíos: no es un gasto que se paga todos los meses). */
  promedioCents: number;
  totalCents: number;
  ultimoCents: number;
  ultimoMes: string;
  /** Último contra el promedio, en porcentaje. `null` si no hay con qué comparar. */
  variacionPct: number | null;
  /** Si el mes que se está mirando ya tiene una carga de este grupo. */
  mesActualCargado: boolean;
  /** IVA promedio discriminado por mes con gasto; `null` si nunca se discriminó. */
  ivaPromedioCents: number | null;
  serie: MesDeRecurrente[];
};

/** «  La  Segunda » → «La Segunda». Un doble espacio interior dejaba el egreso afuera del grupo. */
export function normalizarProveedor(valor: string | null | undefined) {
  return (valor ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Lo mínimo que necesita la vista. Así se puede alimentar con una consulta acotada a `AccountingEntry`
 * en vez de armar el informe completo de doce meses (ingresos, sueldos, combustible) para tirar casi
 * todo. `AccountingExpenseRecord` encaja igual.
 */
export type EgresoParaRecurrentes = {
  category: string;
  amountCents: number;
  currency: string;
  occurredAt: Date;
  vendor: string | null;
  ivaCents?: number | null;
};

/**
 * Agrupa por proveedor + categoría los egresos que aparecen en **dos meses o más** del rango. Un
 * gasto suelto (una reparación) no es recurrente: queda afuera y se ve en la tabla de egresos.
 */
export function egresosRecurrentes(
  expenses: EgresoParaRecurrentes[],
  meses: string[],
  mesActual = meses.at(-1) ?? ""
): EgresoRecurrente[] {
  const grupos = new Map<
    string,
    { category: string; vendor: string; currency: string; porMes: Map<string, { cents: number; cargas: number; iva: number }> }
  >();

  for (const expense of expenses) {
    const mes = mesDeFecha(expense.occurredAt);
    if (!meses.includes(mes)) continue;
    const vendor = normalizarProveedor(expense.vendor);
    // Sin proveedor no es un gasto recurrente de nadie: dos compras sueltas en «Otros» no son «un
    // proveedor» que hay que volver a cargar. Se ven en la tabla de egresos, no acá.
    if (!vendor) continue;
    const key = `${expense.category}|${vendor.toLocaleLowerCase("es-AR")}|${expense.currency}`;
    const grupo = grupos.get(key) ?? {
      category: expense.category,
      vendor,
      currency: expense.currency || "ARS",
      porMes: new Map()
    };
    const delMes = grupo.porMes.get(mes) ?? { cents: 0, cargas: 0, iva: 0 };
    delMes.cents += expense.amountCents;
    delMes.cargas += 1;
    delMes.iva += expense.ivaCents ?? 0;
    grupo.porMes.set(mes, delMes);
    grupos.set(key, grupo);
  }

  const recurrentes: EgresoRecurrente[] = [];
  for (const [key, grupo] of grupos) {
    if (grupo.porMes.size < 2) continue;

    const serie: MesDeRecurrente[] = meses.map((mes) => {
      const delMes = grupo.porMes.get(mes);
      return { mes, label: etiquetaDeMes(mes), cents: delMes?.cents ?? 0, cargas: delMes?.cargas ?? 0 };
    });

    const conGasto = serie.filter((item) => item.cents > 0);
    // Dos cargas de $0 (el reporte de YPF guarda el importe ausente como cero) no son dos meses de
    // gasto: dividir por cero dejaba «$ NaN» en pantalla y en el Excel.
    if (conGasto.length === 0) continue;
    const totalCents = conGasto.reduce((suma, item) => suma + item.cents, 0);
    const promedioCents = Math.round(totalCents / conGasto.length);
    const ultimo = [...conGasto].reverse()[0];
    const ultimoCents = ultimo?.cents ?? 0;
    const ivas = [...grupo.porMes.values()].filter((delMes) => delMes.iva > 0);
    const ivaPromedioCents = ivas.length
      ? Math.round(ivas.reduce((suma, delMes) => suma + delMes.iva, 0) / ivas.length)
      : null;

    recurrentes.push({
      key,
      category: grupo.category,
      categoryLabel: ACCOUNTING_CATEGORY_LABELS[grupo.category as keyof typeof ACCOUNTING_CATEGORY_LABELS] ?? grupo.category,
      vendor: grupo.vendor,
      currency: grupo.currency,
      mesesConGasto: conGasto.length,
      mesesDelRango: meses.length,
      promedioCents,
      totalCents,
      ultimoCents,
      ultimoMes: ultimo?.mes ?? "",
      variacionPct: promedioCents > 0 ? Math.round(((ultimoCents - promedioCents) / promedioCents) * 100) : null,
      mesActualCargado: (grupo.porMes.get(mesActual)?.cents ?? 0) > 0,
      ivaPromedioCents,
      serie
    });
  }

  // Primero lo que falta cargar este mes (es lo que hay que hacer), después por peso mensual.
  return recurrentes.sort((a, b) => {
    if (a.mesActualCargado !== b.mesActualCargado) return a.mesActualCargado ? 1 : -1;
    return b.promedioCents - a.promedioCents;
  });
}

/** Lo que todavía no se cargó del mes que se está mirando, sumado: «te falta cargar $X». */
export function faltaCargarEsteMes(recurrentes: EgresoRecurrente[]) {
  const porMoneda = new Map<string, number>();
  for (const grupo of recurrentes) {
    if (grupo.mesActualCargado) continue;
    porMoneda.set(grupo.currency, (porMoneda.get(grupo.currency) ?? 0) + grupo.promedioCents);
  }
  return [...porMoneda.entries()].map(([currency, cents]) => ({ currency, cents }));
}

/**
 * Hoja «Recurrentes»: una fila por proveedor y una columna por mes con el importe. Es la extracción
 * que sirve para comparar contra el banco o para ver aumentos de un vistazo.
 */
export function hojaRecurrentes(
  recurrentes: EgresoRecurrente[],
  meses: string[],
  etiquetaRango: string,
  opciones: { ivaActivo?: boolean } = {}
): ExportSheet {
  // La columna de IVA sólo existe si el modo está prendido: el libro tiene que decir lo mismo que la
  // pantalla, no exportar un dato que la vista no muestra.
  const ivaActivo = opciones.ivaActivo === true;
  const encabezado = [
    "Proveedor",
    "Categoría",
    "Moneda",
    "Meses",
    "Promedio por mes",
    "Total del rango",
    "Último importe",
    "Mes del último",
    "Variación vs promedio",
    ...(ivaActivo ? ["IVA promedio"] : []),
    ...meses.map(etiquetaDeMes)
  ];
  const desdeMeses = 10 + (ivaActivo ? 1 : 0);

  const filas: ExportCell[][] = recurrentes.map((grupo) => [
    text(grupo.vendor || "(sin proveedor)"),
    text(grupo.categoryLabel),
    text(grupo.currency),
    text(`${grupo.mesesConGasto}/${grupo.mesesDelRango}`),
    money(grupo.promedioCents),
    money(grupo.totalCents),
    money(grupo.ultimoCents),
    text(grupo.ultimoMes ? etiquetaDeMes(grupo.ultimoMes) : ""),
    text(grupo.variacionPct === null ? "" : `${grupo.variacionPct > 0 ? "+" : ""}${grupo.variacionPct}%`),
    ...(ivaActivo ? [grupo.ivaPromedioCents === null ? text("") : money(grupo.ivaPromedioCents)] : []),
    ...grupo.serie.map((item) => (item.cents ? money(item.cents) : text("")))
  ]);

  const porMoneda = new Map<string, number>();
  for (const grupo of recurrentes) {
    porMoneda.set(grupo.currency, (porMoneda.get(grupo.currency) ?? 0) + grupo.promedioCents);
  }

  const pie: ExportCell[][] = [];
  if (filas.length) {
    pie.push([]);
    // No es el promedio del rango: es la suma de los promedios de cada proveedor (un proveedor de
    // $900 en dos meses aporta $900, no $150). El rótulo tiene que decir lo que la celda es.
    pie.push([text(`Suma de promedios por proveedor · ${etiquetaRango}`), text(""), text("Moneda"), text(""), text("Suma de promedios")]);
    for (const [currency, cents] of porMoneda) {
      pie.push([text(""), text(""), text(currency), text(""), money(cents)]);
    }
  }

  pie.push([]);
  pie.push([
    text("Criterio"),
    text(
      "Entra acá el proveedor que aparece en 2 meses o más del rango. El promedio se calcula sólo sobre los meses con gasto: un seguro que se paga cada tres meses no se divide por doce."
    )
  ]);

  return {
    name: "Recurrentes",
    header: encabezado,
    widths: [30, 22, 8, 9, 16, 16, 14, 12, 20, ...(ivaActivo ? [14] : []), ...meses.map(() => 12)],
    rows: filas.length ? [...filas, ...pie] : [[text("No hay egresos recurrentes en el rango.")]],
    rightColumns: [4, 5, 6, ...(ivaActivo ? [9] : []), ...meses.map((_, indice) => desdeMeses + indice)]
  };
}
