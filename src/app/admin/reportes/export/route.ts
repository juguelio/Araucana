import { abarcaMesesCompletos, avisoPeriodoSalarial, hojaPagosPorPeriodo, pagosDelPeriodoSalarial } from "@/lib/accounting/pagos-de-sueldos";
import { buildAccountingWorkbook } from "@/lib/accounting/export";
import { buildIvaSheet, ivaInformativoActivo } from "@/lib/accounting/iva";
import { egresosRecurrentes, hojaRecurrentes, mesesDelRango } from "@/lib/accounting/recurring";
import { exportFileName } from "@/lib/accounting/export-rows";
import { createMonthPeriod, createRangePeriod, getAccountingReport } from "@/lib/accounting/service";
import { AuthorizationError, requireAccountingUser } from "@/lib/auth/service";
import { prisma } from "@/lib/db/prisma";
import { recordDownload } from "@/lib/audit/download";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Descarga del reporte contable con los mismos filtros de la pantalla. ADMIN y contador (sólo lectura). */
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
  const vehicleId = params.get("vehicleId") || undefined;

  const period = from && to ? createRangePeriod(from, to) : createMonthPeriod(month);
  const vehicle = vehicleId
    ? await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { name: true } })
    : null;
  const report = await getAccountingReport({ period, vehicleId });

  const meta = {
    periodLabel: period.label,
    from: period.from,
    to: period.to,
    vehicleName: vehicle?.name ?? null,
    generatedAt: new Date()
  };

  // Con el modo prendido, el libro suma la hoja de IVA informativo (no cambia ningún total).
  const ivaActivo = await ivaInformativoActivo();
  const extra = ivaActivo ? [buildIvaSheet(report.expenses)] : [];

  // Si el rango es de varios meses, la hoja de recurrentes tiene sentido (con un mes suelto, no:
  // «recurrente» es justamente lo que se repite). Es la extracción para comparar contra el banco.
  const mesesExport = mesesDelRango(period.from, new Date(period.to.getTime() - 1));
  if (mesesExport.length > 1) {
    // El IVA de la hoja sigue al interruptor: si está apagado, el libro no muestra una columna que la
    // pantalla esconde.
    extra.push(hojaRecurrentes(egresosRecurrentes(report.expenses, mesesExport), mesesExport, period.label, { ivaActivo }));
  }
  if (abarcaMesesCompletos(period)) {
    extra.push(hojaPagosPorPeriodo(await pagosDelPeriodoSalarial(period, vehicleId), report.expenses));
  } else {
    // El Excel no puede salir más corto sin avisar: si el rango tiene días sueltos, se explica.
    const aviso = avisoPeriodoSalarial(period);
    if (aviso) extra.push(aviso);
  }
  const workbook = await buildAccountingWorkbook(report, meta, extra);

  await recordDownload(request, downloader, {
    entity: "ACCOUNTING_ENTRY", entityLabel: `Reporte contable · ${period.label}${vehicle ? ` · ${vehicle.name}` : ""}`,
    summary: "Reporte contable descargado en Excel."
  });

  return new Response(new Uint8Array(workbook), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${exportFileName(meta)}"`,
      "Content-Length": String(workbook.byteLength),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
