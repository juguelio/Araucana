import type { ServicioDeJornada } from "@/lib/operations/jornada";
import { BASE, claveDeTramo, inicioDelDia, mismoLugar, type ContextoPanel, type NavePanel } from "./panel-disponibilidad";

type Ocupacion = { servicio: ServicioDeJornada; desde: number; hasta: number; driverId: string | null };
export type AvisoRegreso = {
  nave: NavePanel;
  chofer: string | null;
  servicio: ServicioDeJornada;
  origen: string;
  destino: string;
  desde: number;
  proximo: Ocupacion | null;
};

const MINUTO = 60_000;
const DIA = 1440 * MINUTO;

/** Un hueco en la agenda de la nave. La llegada es programada y el chofer es el que hizo la ida. */
export function avisosDeRegreso(servicios: readonly ServicioDeJornada[], dia: string, ahora: number, ctx: ContextoPanel) {
  const inicio = inicioDelDia(dia);
  const fin = inicio + DIA;
  const avisos: AvisoRegreso[] = [];
  if (ahora >= fin) return avisos;

  const agendas = new Map<string, Ocupacion[]>();
  for (const servicio of servicios) {
    const turnos = servicio.turnosDeNave ?? servicio.unidades.map((u) => ({ ...u, desde: servicio.desde, hasta: servicio.hasta }));
    for (const { vehicleId, driverId, desde, hasta } of turnos) {
      const agenda = agendas.get(vehicleId) ?? [];
      // Un compromiso sin hora impide ofrecer la unidad durante ese día.
      agenda.push({ servicio, driverId, desde, hasta: servicio.sinHorario ? desde + DIA : hasta });
      agendas.set(vehicleId, agenda);
    }
  }
  for (const nave of ctx.naves) {
    const agenda = (agendas.get(nave.id) ?? []).sort((a, b) => a.desde - b.desde);
    for (const turno of agenda) {
      const { servicio, desde, hasta } = turno;
      const { origen, destino } = servicio;
      if (servicio.area !== "especiales" && servicio.area !== "rutas") continue;
      if (!origen || !destino || mismoLugar(destino, BASE) || mismoLugar(destino, origen)) continue;
      if (hasta < inicio - DIA || hasta >= fin || hasta <= desde) continue;
      // Sólo la nave que cubre la llegada del último tramo puede quedar en ese destino.
      if (servicio.area === "especiales" && !(servicio.llegadaItinerario != null &&
        desde < servicio.llegadaItinerario && servicio.llegadaItinerario <= hasta)) continue;
      // Dos servicios simultáneos de la misma nave vuelven incierto cuál de los recorridos hizo.
      if (agenda.some((otro) => otro !== turno && otro.desde < hasta && otro.hasta > desde)) continue;
      const proximo = agenda.find((otro) => otro.desde >= hasta) ?? null;
      if (proximo) {
        const siguienteOrigen = proximo.servicio.origen;
        if (!siguienteOrigen) continue;
        // Ya tiene el regreso tomado; no ofrecerlo otra vez.
        if (mismoLugar(destino, siguienteOrigen) && mismoLugar(origen, proximo.servicio.destino)) continue;
        const traslado = mismoLugar(destino, siguienteOrigen) ? 0 : ctx.traslados[claveDeTramo(destino, siguienteOrigen)];
        if (traslado === undefined || Math.max(inicio, ahora, hasta) >= proximo.desde - traslado * MINUTO) continue;
      }
      avisos.push({ nave, chofer: turno.driverId, servicio, origen, destino, desde: hasta, proximo });
    }
  }
  return avisos.sort((a, b) => a.desde - b.desde || a.nave.name.localeCompare(b.nave.name, "es"));
}
