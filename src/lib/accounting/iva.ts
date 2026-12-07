/**
 * IVA informativo (7-dic).
 *
 * No es contabilidad de impuestos: no hay libro IVA, ni débito/crédito fiscal, ni presentación. Es
 * un dato al lado del gasto —cuánto IVA hay adentro del importe que se pagó— para que el contador lo
 * vea sin pedir la carpeta de facturas.
 *
 * Por eso arranca **apagado y detrás de un interruptor**: un día se prende y al otro se apaga sin
 * dejar números raros, porque no entra en ningún total. Los importes ya cargados conservan lo que
 * tengan discriminado; apagar el modo sólo esconde el campo.
 */

import { prisma } from "@/lib/db/prisma";
import { recordAudit, type AuditActor } from "@/lib/audit/record";
import { getSetting, setSetting } from "@/lib/settings/app-settings";
import { money, text, type ExportCell, type ExportSheet } from "./export-rows";
import type { AccountingExpenseRecord } from "./types";

export const IVA_INFORMATIVO_SETTING = "accounting.iva.informativo";
export const IVA_ON = "on";

// Las cuentas y las alícuotas viven en `iva-tasas.ts` (sin Prisma): el formulario de egresos es un
// componente de cliente y no puede arrastrar el cliente de base al navegador.
export { IVA_RATES, esAlícuotaValida, ivaDeImporte, netoDeImporte } from "./iva-tasas";
import { ivaDeImporte } from "./iva-tasas";

export async function ivaInformativoActivo(): Promise<boolean> {
  return (await getSetting(IVA_INFORMATIVO_SETTING)) === IVA_ON;
}

export async function setIvaInformativo(activo: boolean, actor?: AuditActor | null) {
  await setSetting(IVA_INFORMATIVO_SETTING, activo ? IVA_ON : null, actor?.email ?? null);
  await prisma.$transaction(async (tx) => {
    await recordAudit(tx, {
      actor,
      action: "UPDATE",
      entity: "ACCOUNTING_ENTRY",
      entityId: IVA_INFORMATIVO_SETTING,
      entityLabel: "IVA informativo",
      summary: activo
        ? "IVA informativo prendido: los egresos nuevos pueden discriminar IVA (no suma en ningún total)."
        : "IVA informativo apagado: los egresos vuelven a cargarse sin IVA discriminado.",
      changes: null
    });
  });
}

const encabezado = ["Fecha", "Categoría", "Proveedor", "Importe", "Alícuota", "IVA incluido", "Neto", "Moneda"];

/**
 * Hoja «IVA (informativo)»: una fila por egreso con IVA discriminado y el total. El nombre y la nota
 * dicen en letras que **no suma** en el reporte, para que nadie lo cruce con la recaudación.
 */
export function buildIvaSheet(expenses: AccountingExpenseRecord[]): ExportSheet {
  const conIva = expenses.filter((expense) => (expense.ivaCents ?? 0) > 0);
  const totalPorMoneda = new Map<string, { iva: number; neto: number; importe: number }>();

  const filas: ExportCell[][] = conIva
    .slice()
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
    .map((expense) => {
      const currency = expense.currency || "ARS";
      const alicuota = expense.ivaRate ?? "";
      const iva = expense.ivaCents ?? 0;
      const acumulado = totalPorMoneda.get(currency) ?? { iva: 0, neto: 0, importe: 0 };
      acumulado.iva += iva;
      acumulado.importe += expense.amountCents;
      acumulado.neto += expense.amountCents - iva;
      totalPorMoneda.set(currency, acumulado);

      return [
        { v: new Date(Date.UTC(expense.occurredAt.getUTCFullYear(), expense.occurredAt.getUTCMonth(), expense.occurredAt.getUTCDate())), fmt: "date" },
        text(expense.category),
        text(expense.vendor ?? ""),
        money(expense.amountCents),
        text(alicuota ? `${alicuota}%` : ""),
        money(iva),
        money(expense.amountCents - iva),
        text(currency)
      ];
    });

  const pie: ExportCell[][] = [];
  if (filas.length) {
    pie.push([]);
    pie.push([text("Total por moneda"), text(""), text(""), text("Importe"), text(""), text("IVA"), text("Neto")]);
    for (const [currency, total] of totalPorMoneda) {
      pie.push([text(currency), text(""), text(""), money(total.importe), text(""), money(total.iva), money(total.neto)]);
    }
  }

  pie.push([]);
  pie.push([
    text("Nota"),
    text(
      "El IVA de esta hoja es informativo: está incluido en el importe del egreso y no se suma ni se resta en Resumen, Ingresos, Gastos ni en el saldo. No reemplaza la presentación de IVA."
    )
  ]);

  return {
    name: "IVA (informativo)",
    header: encabezado,
    widths: [12, 22, 28, 14, 10, 14, 14, 8],
    rows: filas.length ? [...filas, ...pie] : [[text("No hay egresos con IVA discriminado en el período.")]],
    rightColumns: [3, 5, 6]
  };
}
