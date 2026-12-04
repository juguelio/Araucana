/**
 * Consumos de combustible por unidad, del reporte de YPF Ruta.
 *
 * El rendimiento se calcula entre dos cargas **consecutivas con odómetro**: kilómetros recorridos
 * sobre litros cargados en la segunda. Si falta el odómetro (el playero lo deja vacío o carga un
 * número viejo) no se inventa nada: esa carga no aporta tramo.
 */

export type CargaDeCombustible = {
  occurredAt: Date;
  liters: number;
  amountArs: number;
  odometerKm: number | null;
};

export type Rendimiento = { desde: Date; hasta: Date; km: number; liters: number; kmPorLitro: number };

/** Los tramos entre cargas consecutivas que tienen odómetro, del más viejo al más nuevo. */
export function rendimientosDeCargas(cargas: CargaDeCombustible[]): Rendimiento[] {
  const conOdometro = cargas
    .filter((c) => typeof c.odometerKm === "number" && Number.isFinite(c.odometerKm) && c.odometerKm > 0)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

  const tramos: Rendimiento[] = [];
  for (let i = 1; i < conOdometro.length; i += 1) {
    const previa = conOdometro[i - 1];
    const actual = conOdometro[i];
    const km = (actual.odometerKm as number) - (previa.odometerKm as number);
    // Un odómetro que baja es un error de carga, no un auto que anda para atrás.
    if (km <= 0 || actual.liters <= 0) continue;
    tramos.push({
      desde: previa.occurredAt,
      hasta: actual.occurredAt,
      km,
      liters: actual.liters,
      kmPorLitro: Number((km / actual.liters).toFixed(2))
    });
  }
  return tramos;
}

/** Promedio ponderado del período: kilómetros totales sobre litros totales, no promedio de promedios. */
export function rendimientoPromedio(tramos: Rendimiento[]): number | null {
  const km = tramos.reduce((total, t) => total + t.km, 0);
  const litros = tramos.reduce((total, t) => total + t.liters, 0);
  return litros > 0 ? Number((km / litros).toFixed(2)) : null;
}

/** La patente como la escribe la gente («AA 724 ZR», «aa-724-zr») queda comparable con la de la ficha. */
export function patenteNormalizada(patente: string): string {
  return patente.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
