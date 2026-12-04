import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { odometroActual } from "./kilometraje";
import type { FilaDeReporte } from "./reporte-ypf";

/**
 * Carga en la base las filas de un reporte de YPF Ruta.
 *
 * Es idempotente por **patente + fecha + litros**: el cliente suele mandar el mismo reporte dos veces
 * (o uno que solapa el anterior) y sin esto el consumo de la unidad se duplicaría, que es justo el
 * número con el que después se decide un service.
 */

export type ResumenDeImportacion = {
  leidas: number;
  creadas: number;
  yaEstaban: number;
  sinUnidad: number;
  patentesSinUnidad: string[];
};

export async function importarConsumos(filas: FilaDeReporte[]): Promise<ResumenDeImportacion> {
  const naves = await prisma.vehicle.findMany({ where: { licensePlate: { not: null } }, select: { id: true, licensePlate: true } });
  const porPatente = new Map<string, string>(
    naves.map((n): [string, string] => [String(n.licensePlate).toUpperCase().replace(/[^A-Z0-9]/g, ""), n.id])
  );

  let creadas = 0;
  let yaEstaban = 0;
  let sinUnidad = 0;
  const patentesSinUnidad = new Set<string>();

  for (const fila of filas) {
    const vehicleId = porPatente.get(fila.plate) ?? null;
    if (!vehicleId) {
      sinUnidad += 1;
      patentesSinUnidad.add(fila.plate);
    }
    // Ventana de 90 segundos en vez de igualdad exacta: la misma carga no cambia de minuto, y así un
    // redondeo de zona horaria o de segundos no hace que el reporte se duplique al subirlo de nuevo.
    const desde = new Date(fila.occurredAt.getTime() - 90_000);
    const hasta = new Date(fila.occurredAt.getTime() + 90_000);
    // Los litros van como Decimal de dos decimales, no como `number`: 28.02 en coma flotante es
    // 28.019999… y contra una columna DECIMAL no matchea nunca, así que el reporte se duplicaba.
    const litros = new Prisma.Decimal(fila.liters.toFixed(2));
    const existente = await prisma.fuelLoad.findFirst({
      where: { plate: fila.plate, liters: litros, occurredAt: { gte: desde, lte: hasta } },
      select: { id: true }
    });
    if (existente) {
      yaEstaban += 1;
      continue;
    }
    await prisma.fuelLoad.create({ data: { ...fila, liters: litros, amountArs: new Prisma.Decimal(fila.amountArs.toFixed(2)), vehicleId } });
    creadas += 1;

    // El odómetro que anota el playero es el kilometraje real de la unidad: con esto el service
    // preventivo se mantiene solo, sin que nadie lo copie a mano. Nunca baja el km ya conocido.
    if (vehicleId && fila.odometerKm) {
      // Sólo se registra si el km entra en la serie creíble de la unidad: el playero tipea cualquier
      // cosa (`1234`) y una lectura así rompería el service preventivo.
      const lecturas = await prisma.vehicleOdometerReading.findMany({ where: { vehicleId }, select: { km: true, readAt: true } });
      const creible = odometroActual([...lecturas.map((l) => ({ km: l.km, at: l.readAt })), { km: fila.odometerKm, at: fila.occurredAt }]);
      if (creible?.km === fila.odometerKm) {
        await prisma.vehicleOdometerReading.create({
          data: { vehicleId, km: fila.odometerKm, readAt: fila.occurredAt, source: "YPF" }
        });
      }
    }
  }

  return { leidas: filas.length, creadas, yaEstaban, sinUnidad, patentesSinUnidad: [...patentesSinUnidad] };
}
