import { abarcaMesesCompletos, avisoPeriodoSalarial, hojaPagosPorPeriodo, pagosDelPeriodoSalarial } from "@/lib/accounting/pagos-de-sueldos";
import { buildAccountingWorkbook } from "@/lib/accounting/export";
import { buildIvaSheet, ivaInformativoActivo } from "@/lib/accounting/iva";
import { exportFileName } from "@/lib/accounting/export-rows";
import { buildPaqueteDelContador } from "@/lib/accounting/package";
import { createMonthPeriod, createRangePeriod, getAccountingReport } from "@/lib/accounting/service";
import { AuthorizationError, requireAccountingUser } from "@/lib/auth/service";
import { recordDownload } from "@/lib/audit/download";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Paquete del contador (#572): el mismo Excel del mes **más** las hojas Anulados y Adelantos.
 *
 * Es el archivo que se manda al contador después de cerrar el mes; el cierre congela los números,
 * esto los entrega con el detalle de lo que no suma. ADMIN y contador (sólo lectura).
 */
export async function GET(request: Request) {
  let downloader;
  try {
    downloader = await requireAccountingUser(request);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return new Response("No autorizado", { status: 401 });
    }

    throw error;
  }

  const params = new URL(request.url).searchParams;
  const month = params.get("month") ?? undefined;
  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;

  const period = from && to ? createRangePeriod(from, to) : createMonthPeriod(month);
  const report = await getAccountingReport({ period });
  // La hoja de IVA informativo va con el paquete cuando el modo está prendido.
  const extra = [
    ...(await buildPaqueteDelContador(period)),
    ...((await ivaInformativoActivo()) ? [buildIvaSheet(report.expenses)] : [])
  ];

  const meta = {
    periodLabel: period.label,
    from: period.from,
    to: period.to,
    vehicleName: null,
    generatedAt: new Date()
  };

  if (abarcaMesesCompletos(period)) {
    extra.push(hojaPagosPorPeriodo(await pagosDelPeriodoSalarial(period), report.expenses));
  } else {
    // Si el período no son meses enteros, el paquete dice por qué no trae sueldos en vez de omitirlos.
    const aviso = avisoPeriodoSalarial(period);
    if (aviso) extra.push(aviso);
  }
  const workbook = await buildAccountingWorkbook(report, meta, extra);
  const nombre = exportFileName(meta).replace("araucana-contabilidad-", "araucana-paquete-contador-");

  await recordDownload(request, downloader, {
    entity: "ACCOUNTING_ENTRY",
    entityLabel: `Paquete del contador · ${period.label}`,
    summary: "Paquete del contador descargado en Excel (incluye anulados y adelantos)."
  });

  return new Response(new Uint8Array(workbook), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${nombre}"`,
      "Content-Length": String(workbook.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
