"use server";

import { redirect } from "next/navigation";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { recordAudit } from "@/lib/audit/record";
import { prisma } from "@/lib/db/prisma";
import { importarConsumos } from "@/lib/fleet/importar-consumos";
import { ReporteInvalido, leerReporteYpf } from "@/lib/fleet/reporte-ypf";

/**
 * Importar el reporte mensual de YPF Ruta desde la pantalla, sin script ni consola.
 * El archivo se procesa en memoria: no se guarda en ningún lado, sólo quedan las cargas en la base.
 */
export async function importarReporteYpfAction(formData: FormData) {
  const actor = await getCurrentOfficeUserOrRedirect();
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

/**
 * Asignar a una nave una carga que YPF trajo por DNI del chofer, sin patente (4-dic). Sólo si todavía
 * no tiene nave: así un doble click o una pestaña vieja no pisa una asignación hecha por otro. Desde
 * ahí cuenta en el consumo de esa nave y en su egreso de Contabilidad, que se arma al leer.
 */
export async function asignarCargaAction(formData: FormData) {
  const actor = await getCurrentOfficeUserOrRedirect();
  const cargaId = String(formData.get("carga") ?? "");
  const vehicleId = String(formData.get("nave") ?? "");
  const mes = String(formData.get("mes") ?? "");
  const volver = (extra: string) => `/admin/naves/consumos?${mes ? `mes=${encodeURIComponent(mes)}&` : ""}${extra}#sin-unidad`;
  if (!cargaId || !vehicleId) redirect(volver("asignada=falta-nave"));

  const nave = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true, name: true } });
  if (!nave) redirect(volver("asignada=falta-nave"));
  const { count } = await prisma.fuelLoad.updateMany({ where: { id: cargaId, vehicleId: null }, data: { vehicleId: nave.id } });
  if (!count) redirect(volver("asignada=ya-tenia"));

  const carga = await prisma.fuelLoad.findUnique({ where: { id: cargaId }, select: { plate: true, liters: true, occurredAt: true, driverName: true } });
  await recordAudit(prisma, {
    actor: { id: actor.id, name: actor.name ?? actor.email ?? "Admin", role: actor.role },
    action: "UPDATE",
    entity: "VEHICLE",
    entityId: nave.id,
    summary: `Carga de combustible de ${carga?.driverName ?? carga?.plate ?? "un chofer"} asignada a ${nave.name}`,
    changes: { nave: { before: null, after: nave.name }, litros: { before: null, after: String(carga?.liters ?? "") } }
  });
  redirect(volver(`asignada=${encodeURIComponent(nave.name)}`));
}
