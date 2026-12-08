import { airportLocalDay, reliableEstimate } from "./data-quality";

export type HorarioDeVuelo<T extends Date | string = Date> = { scheduledAt: T; estimatedAt?: T | null; source?: string };

export const camposHorarioDeVuelo = { scheduledAt: true, estimatedAt: true, source: true } as const;

/** Hora de despegue o aterrizaje informada por la aerolínea. */
export function horaEfectivaDelVuelo<T extends Date | string>(flight: HorarioDeVuelo<T>): T {
  return reliableEstimate(flight) ?? flight.scheduledAt;
}

/** ¿La hora efectiva se corrió respecto de la programada? Con el minuto alcanza: la hoja no muestra segundos. */
export function corrioElHorario(flight: HorarioDeVuelo): boolean {
  return Math.floor(+horaEfectivaDelVuelo(flight) / 60_000) !== Math.floor(+flight.scheduledAt / 60_000);
}

const formatoHora = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});
const formatoDia = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Salta", day: "2-digit", month: "2-digit"
});

/** En un selector o tablero del día programado, explicita la fecha si la estimación cruza medianoche. */
export function horarioVisibleDelVuelo(flight: HorarioDeVuelo<Date | string>, opciones?: { indicarEstimada: boolean }): string {
  const vigente = new Date(horaEfectivaDelVuelo(flight));
  const hora = formatoHora.format(vigente);
  const horario = airportLocalDay(vigente) === airportLocalDay(new Date(flight.scheduledAt))
    ? hora : `${formatoDia.format(vigente)} ${hora}`;
  return opciones?.indicarEstimada && reliableEstimate(flight) ? `${horario} (est.)` : horario;
}
