import { cargarOcupacionDelDia } from "@/lib/fleet/cargar-ocupacion";
import { ocupacionEnVentana, type Ocupacion } from "@/lib/fleet/ocupacion";
import { prisma } from "@/lib/db/prisma";
import { leerTurno, ocupacionParaServicio, type ServicioDelDia } from "./dia";

type ConUnidades = ServicioDelDia & { extraUnits: { id: string; vehicleId: string; driverId: string | null }[] };

export function unidadesDelDia(runs: ConUnidades[]) {
  return runs.flatMap(({ extraUnits, ...run }) => [
    run, ...extraUnits.map(u => ({ ...run, id: u.id, vehicleId: u.vehicleId, driverId: u.driverId }))
  ]);
}

/** Los turnos con nombre son franjas aproximadas, solo una hora exacta permite confirmar el choque. */
export function crucesExternos(date: string, shift: string, ocupaciones: Ocupacion[]) {
  const turno = leerTurno(shift);
  const rango = turno.minutos === null ? turno.cubre : [turno.minutos, turno.minutos + 1];
  if (!rango) return { naves: {}, choferes: {} };
  const midnight = +new Date(date + "T00:00:00-03:00");
  const ventana = { desde: new Date(midnight + rango[0] * 60_000), hasta: new Date(midnight + rango[1] * 60_000) };
  const obtener = (tipo: "nave" | "chofer") => {
    const estados = ocupacionEnVentana(ocupaciones, tipo, ventana);
    if (turno.minutos === null) for (const estado of Object.values(estados)) estado.estado = "posible";
    return estados;
  };
  return { naves: obtener("nave"), choferes: obtener("chofer") };
}

/** Al abrir el selector se comprueba la disponibilidad de todas las unidades, también las adicionales. */
export async function disponibilidadServicio(run: ServicioDelDia & { serviceDate: Date }) {
  const date = run.serviceDate.toISOString().slice(0, 10);
  const [otros, ocupaciones] = await Promise.all([
    prisma.schoolRun.findMany({
      where: { serviceDate: run.serviceDate, id: { not: run.id } },
      select: { id: true, routeName: true, shift: true, driverId: true, vehicleId: true, review: true,
        extraUnits: { select: { id: true, vehicleId: true, driverId: true } } }
    }),
    cargarOcupacionDelDia(date).catch(() => [])
  ]);
  const ocupacion = ocupacionParaServicio(run, unidadesDelDia(otros), crucesExternos(date, run.shift, ocupaciones));
  return { ocupacionNaves: ocupacion.naves, ocupacionChoferes: ocupacion.choferes };
}
