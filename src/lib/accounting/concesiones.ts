import { normalizarNombre } from "@/lib/school-runs/import-key";
import { etiquetaDeConcesion, normalizarTipoDeConcesion } from "@/lib/school-runs/kinds";

/** Lo mínimo que necesita el cálculo: el servicio de Concesiones con su gente. */
export type ServicioDeConcesion = {
  id: string;
  serviceDate: Date;
  kind: string;
  routeName: string;
  shift: string;
  driverId: string | null;
  vehicleId: string | null;
  driver: { name: string | null; email: string } | null;
  vehicle: { name: string } | null;
};

export type Concesion = {
  /** Clave del grupo: tipo + recorrido normalizados. Sirve de `key` y para ordenar. */
  clave: string;
  /** «Escuela» · «Personal aeropuerto» · «Otro recurrente». */
  tipo: string;
  tipoCrudo: string;
  servicioId: string;
  recorrido: string;
  /** Servicios en el rango (un día con dos turnos son dos). */
  servicios: number;
  /** Días distintos con servicio. */
  dias: number;
  /** Los turnos que se hacen, del más temprano al más tarde. */
  turnos: string[];
  /** Quién lo hace habitualmente (el que más veces apareció). */
  chofer: string | null;
  nave: string | null;
  /** Servicios sin nave o sin chofer: es lo que hay que resolver. */
  sinAsignar: number;
  ultimoServicio: Date;
};

const veces = (valores: (string | null | undefined)[]) => {
  const cuenta = new Map<string, number>();
  for (const valor of valores) {
    const limpio = valor?.trim();
    if (limpio) cuenta.set(limpio, (cuenta.get(limpio) ?? 0) + 1);
  }
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))[0]?.[0] ?? null;
};

export function claveDeConcesion(run: { kind: string; routeName: string }) {
  return `${normalizarTipoDeConcesion(run.kind)}|${normalizarNombre(run.routeName)}`;
}

/**
 * Agrupa por tipo y recorrido. Orden: las que más servicios tienen primero, después por nombre.
 * No filtra por cantidad: una concesión de un solo servicio también es una concesión (a diferencia de
 * los viajes, acá el contrato existe aunque el rango tenga un solo día).
 */
export function concesiones(runs: readonly ServicioDeConcesion[]): Concesion[] {
  const grupos = new Map<string, ServicioDeConcesion[]>();
  for (const run of runs) {
    const clave = claveDeConcesion(run);
    const grupo = grupos.get(clave) ?? [];
    grupo.push(run);
    grupos.set(clave, grupo);
  }

  return [...grupos.entries()]
    .map(([clave, servicios]) => {
      const fechas = servicios.map((run) => run.serviceDate.getTime());
      const delPrimero = servicios[0]!;
      return {
        clave,
        servicioId: delPrimero.id,
        tipo: etiquetaDeConcesion(delPrimero.kind),
        tipoCrudo: normalizarTipoDeConcesion(delPrimero.kind),
        recorrido: delPrimero.routeName.trim(),
        servicios: servicios.length,
        dias: new Set(fechas).size,
        turnos: [...new Set(servicios.map((run) => run.shift.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es", { numeric: true })),
        chofer: veces(servicios.map((run) => run.driver?.name ?? run.driver?.email ?? null)),
        nave: veces(servicios.map((run) => run.vehicle?.name ?? null)),
        sinAsignar: servicios.filter((run) => !run.driverId || !run.vehicleId).length,
        ultimoServicio: new Date(Math.max(...fechas))
      };
    })
    .sort((a, b) => b.servicios - a.servicios || a.recorrido.localeCompare(b.recorrido, "es", { numeric: true }));
}
