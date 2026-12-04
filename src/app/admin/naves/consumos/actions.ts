"use server";

import { redirect } from "next/navigation";
import { getCurrentAdminOrRedirect } from "@/lib/auth/admin";
import { recordAudit } from "@/lib/audit/record";
import { prisma } from "@/lib/db/prisma";
import { importarConsumos } from "@/lib/fleet/importar-consumos";
import { ReporteInvalido, leerReporteYpf } from "@/lib/fleet/reporte-ypf";

/**
 * Importar el reporte mensual de YPF Ruta desde la pantalla, sin script ni consola.
 * El archivo se procesa en memoria: no se guarda en ningún lado, sólo quedan las cargas en la base.
 */
export async function importarReporteYpfAction(formData: FormData) {
  const actor = await getCurrentAdminOrRedirect();
  const archivo = formData.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) redirect("/admin/naves/consumos?error=sin-archivo");

  const bytes = Buffer.from(await archivo.arrayBuffer());
  let resumen;
  try {
    const filas = await leerReporteYpf(bytes);
    resumen = await importarConsumos(filas);
  } catch (error) {
    const motivo = error instanceof ReporteInvalido ? error.message : "No se pudo leer el archivo.";
    redirect(`/admin/naves/consumos?error=${encodeURIComponent(motivo)}`);
  }

  await recordAudit(prisma, {
    actor: { id: actor.id, name: actor.name ?? actor.email ?? "Admin", role: actor.role },
    action: "IMPORT",
    entity: "VEHICLE",
    summary: `Reporte de YPF Ruta importado: ${archivo.name}`,
    changes: {
      cargas: { before: null, after: String(resumen.creadas) },
      repetidas: { before: null, after: String(resumen.yaEstaban) },
      sinUnidad: { before: null, after: String(resumen.sinUnidad) }
    }
  });

  redirect(
    `/admin/naves/consumos?creadas=${resumen.creadas}&repetidas=${resumen.yaEstaban}&sinUnidad=${resumen.sinUnidad}` +
      `&archivo=${encodeURIComponent(archivo.name)}`
  );
}
