import { cargarOcupacionDelDia } from "@/lib/fleet/cargar-ocupacion";
import { shiftDateKey } from "@/lib/operations/day-board";
import { cargarMapaDeRecorridos } from "@/lib/operations/route-map-repository";

export async function readMapWindow(date: string, canEditRoutes: boolean) {
  const firstDay = shiftDateKey(date, -3);
  const lastDay = shiftDateKey(date, 3);
  const [data, occupations] = await Promise.all([
    cargarMapaDeRecorridos(date, canEditRoutes), cargarOcupacionDelDia(firstDay, lastDay)
  ]);
  return { data, occupations, firstDay, lastDay };
}
