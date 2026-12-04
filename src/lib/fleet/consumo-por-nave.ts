/**
 * Consumo de la flota a partir de las cargas de YPF Ruta.
 *
 * El panel de Contabilidad leía sólo los egresos cargados a mano, así que después de importar el
 * reporte seguía diciendo «sin cargas de combustible». Esto agrupa las cargas reales por nave y saca
 * lo que sirve para decidir: litros, plata, km del período y costo por km.
 */

export type CargaParaConsumo = {
  vehicleId: string | null;
  plate: string;
  liters: number | { toString(): string };
  amountArs: number | { toString(): string };
  odometerKm: number | null;
  occurredAt: Date;
  vehicle?: { id: string; name: string; internalNumber: string | null } | null;
};

export type ConsumoDeNave = {
  clave: string;
  nave: string;
  interno: string | null;
  litros: number;
  importeArs: number;
  cargas: number;
  /// Km recorridos en el período: suma de los tramos entre cargas consecutivas. `null` sin dos lecturas.
  km: number | null;
  /// $ por km del período. `null` si no hay km.
  costoPorKm: number | null;
};

const aNumero = (valor: number | { toString(): string }): number =>
  typeof valor === "number" ? valor : Number(valor.toString());

/** Un salto de más de 5.000 km entre dos cargas del mismo mes es un odómetro mal tipeado, no un viaje. */
const SALTO_MAXIMO_KM = 5_000;

export function consumoPorNave(cargas: CargaParaConsumo[]): ConsumoDeNave[] {
  const grupos = new Map<string, { consumo: ConsumoDeNave; lecturas: Array<{ km: number; at: number }> }>();
  for (const carga of cargas) {
    const clave = carga.vehicleId ?? `sin-unidad:${carga.plate}`;
    const actual = grupos.get(clave);
    const odometroValido = typeof carga.odometerKm === "number" && carga.odometerKm > 0 ? carga.odometerKm : null;
    const grupo =
      actual ??
      {
        consumo: {
          clave,
          nave: carga.vehicle?.name ?? `Sin unidad (${carga.plate})`,
          interno: carga.vehicle?.internalNumber ?? null,
          litros: 0,
          importeArs: 0,
          cargas: 0,
          km: null,
          costoPorKm: null
        },
        lecturas: [] as Array<{ km: number; at: number }>
      };
    grupo.consumo.litros += aNumero(carga.liters);
    grupo.consumo.importeArs += aNumero(carga.amountArs);
    grupo.consumo.cargas += 1;
    if (odometroValido !== null) grupo.lecturas.push({ km: odometroValido, at: +new Date(carga.occurredAt) });
    grupos.set(clave, grupo);
  }

  return [...grupos.values()]
    .map(({ consumo, lecturas }) => {
      // Tramos entre cargas consecutivas: así una lectura vieja o un odómetro mal tipeado no infla el
      // mes (con máximo − mínimo, una carga con 1 km daba 240.000 km recorridos).
      const ordenadas = [...lecturas].sort((a, b) => a.at - b.at);
      let km: number | null = null;
      for (let i = 1; i < ordenadas.length; i += 1) {
        const tramo = ordenadas[i].km - ordenadas[i - 1].km;
        if (tramo > 0 && tramo <= SALTO_MAXIMO_KM) km = (km ?? 0) + tramo;
      }
      return {
        ...consumo,
        litros: Number(consumo.litros.toFixed(2)),
        importeArs: Number(consumo.importeArs.toFixed(2)),
        km,
        costoPorKm: km && km > 0 ? Number((consumo.importeArs / km).toFixed(2)) : null
      };
    })
    .sort((a, b) => b.importeArs - a.importeArs);
}
