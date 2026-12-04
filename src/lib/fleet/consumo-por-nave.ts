import { cercaDeLaReferencia, kmDelPeriodo } from "./kilometraje";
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

export function claveDeNave(carga: { vehicleId: string | null; plate: string }): string {
  return carga.vehicleId ?? `sin-unidad:${carga.plate}`;
}

/**
 * `referencias`: el km creíble de cada nave al cierre del período, para descartar km mal tipeados que
 * por casualidad crecen (`1 → 1000 → 2000`). Sin referencias se comporta como antes.
 */
export function consumoPorNave(cargas: CargaParaConsumo[], referencias?: ReadonlyMap<string, number>): ConsumoDeNave[] {
  const grupos = new Map<string, { consumo: ConsumoDeNave; lecturas: Array<{ km: number; at: Date }> }>();
  for (const carga of cargas) {
    const clave = claveDeNave(carga);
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
        lecturas: [] as Array<{ km: number; at: Date }>
      };
    grupo.consumo.litros += aNumero(carga.liters);
    grupo.consumo.importeArs += aNumero(carga.amountArs);
    grupo.consumo.cargas += 1;
    if (odometroValido !== null) grupo.lecturas.push({ km: odometroValido, at: new Date(carga.occurredAt) });
    grupos.set(clave, grupo);
  }

  return [...grupos.values()]
    .map(({ consumo, lecturas }) => {
      // Km del mes según la serie creíble de la unidad: la banda con más lecturas. Con máximo − mínimo a
      // secas, una carga tipeada como `1` daba 240.000 km recorridos en un mes.
      const referencia = referencias?.get(consumo.clave);
      const km = kmDelPeriodo(lecturas.filter((lectura) => cercaDeLaReferencia(lectura.km, referencia)));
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
