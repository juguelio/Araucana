/**
 * Horas trabajadas y horas extras de los choferes (8-dic).
 *
 * Hasta acá Sueldos contaba sólo el servicio público (`resumenPorChofer`): un chofer que hacía un
 * viaje especial de tres días figuraba con 0 h. Ahora las horas salen de la Jornada, que junta todos
 * los servicios: público, aeropuerto (vuelos y privados), viajes especiales (con el segundo chofer y
 * los relevos por turno de nave), Chapelco y concesiones.
 *
 * Reglas decididas por Jugue (8-dic):
 *   - Son extras las horas por encima de `umbralDiario` (8 h) en cada día, en hora argentina.
 *   - En un viaje con dos choferes, a cada uno le cuentan todas las horas de su turno.
 *   - Cómo se cuentan los viajes largos (los que pasan de un día a otro) **todavía no está definido**:
 *     el criterio es configurable. «punta-a-punta» cuenta cada hora; «tope-diario» cuenta como máximo
 *     `topeHoras` por día de la parte larga (la noche de pernocte no suma).
 *   - La plata de las extras sólo se calcula si están cargados el divisor del sueldo (horas del mes
 *     para el valor hora) y el recargo. Sin eso se ven las horas y nada se inventa.
 *
 * Todo acá es puro: se prueba sin base.
 */
import { diasDelServicio, type AreaJornada, type ServicioDeJornada } from "@/lib/operations/jornada";

const HORA = 3_600_000;
const DESFASE_AR = 3 * HORA;

export type CriterioViajeLargo = { modo: "punta-a-punta" } | { modo: "tope-diario"; topeHoras: number };

export type ConfigHorasExtras = {
  /** `null` mientras nadie lo definió: se cuenta de punta a punta y la pantalla avisa que es provisorio. */
  criterio: CriterioViajeLargo | null;
  umbralDiario: number;
  /** Horas del mes para sacar el valor hora del sueldo mensual (sueldo / divisor). */
  divisorMensual: number | null;
  /** Recargo de la hora extra, en porcentaje (50 = la hora extra vale 1,5 horas). */
  recargoPct: number | null;
};

export const CONFIG_HORAS_POR_DEFECTO: ConfigHorasExtras = { criterio: null, umbralDiario: 8, divisorMensual: null, recargoPct: null };

/** Un pedazo de tiempo de un chofer en un servicio. */
export type Tramo = {
  driverId: string;
  desde: number;
  hasta: number;
  area: AreaJornada;
  clave: string;
  titulo: string;
  /** El servicio pasa de un día a otro (viaje largo): se le aplica el criterio. */
  largo: boolean;
  /** Horario fijo, no el real (Chapelco de 8 a 18). */
  estimado: boolean;
  /** Concesión sin horario cargado: cuenta el día, no las horas. */
  sinHorario: boolean;
};

/**
 * Los tramos de cada chofer a partir de la Jornada. En viajes especiales se usa el turno de cada
 * nave, así un chofer de relevo cuenta sólo su parte y el segundo chofer cuenta lo mismo que el primero.
 */
export function tramosDeChoferes(servicios: readonly ServicioDeJornada[]): Tramo[] {
  const tramos: Tramo[] = [];
  for (const servicio of servicios) {
    const largo = diasDelServicio(servicio).length > 1;
    const base = {
      area: servicio.area, clave: servicio.clave, titulo: servicio.titulo, largo,
      estimado: servicio.area === "chapelco", sinHorario: Boolean(servicio.sinHorario)
    };
    const ventanas = servicio.turnosDeNave?.length
      ? servicio.turnosDeNave.map((turno) => ({ choferes: [turno.driverId, turno.coDriverId], desde: turno.desde, hasta: turno.hasta }))
      : servicio.unidades.map((unidad) => ({ choferes: [unidad.driverId, unidad.coDriverId], desde: servicio.desde, hasta: servicio.hasta }));
    const vistos = new Set<string>();
    for (const ventana of ventanas) {
      for (const driverId of ventana.choferes) {
        if (!driverId) continue;
        // El mismo chofer en dos naves del mismo servicio con la misma ventana no suma dos veces.
        const llave = `${driverId}:${ventana.desde}:${ventana.hasta}`;
        if (vistos.has(llave)) continue;
        vistos.add(llave);
        tramos.push({ ...base, driverId, desde: ventana.desde, hasta: Math.max(ventana.desde, ventana.hasta) });
      }
    }
  }
  return tramos;
}

/** «AAAA-MM-DD» del día argentino de un instante. */
export const diaArgentino = (instante: number) => new Date(instante - DESFASE_AR).toISOString().slice(0, 10);
const inicioDelDiaAR = (dia: string) => Date.parse(`${dia}T00:00:00.000Z`) + DESFASE_AR;

/** Largo (en horas) de la unión de intervalos: dos servicios superpuestos no suman dos veces. */
function horasDeLaUnion(intervalos: Array<[number, number]>): number {
  const ordenados = intervalos.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let actual: [number, number] | null = null;
  for (const [a, b] of ordenados) {
    if (!actual || a > actual[1]) {
      if (actual) total += actual[1] - actual[0];
      actual = [a, b];
    } else if (b > actual[1]) actual[1] = b;
  }
  if (actual) total += actual[1] - actual[0];
  return total / HORA;
}

/** Lo que queda de `intervalos` fuera de `cubiertos` (para no contar dos veces lo superpuesto). */
function restar(intervalos: Array<[number, number]>, cubiertos: Array<[number, number]>): Array<[number, number]> {
  let resto = intervalos.filter(([a, b]) => b > a);
  for (const [c, d] of cubiertos) {
    resto = resto.flatMap(([a, b]): Array<[number, number]> => {
      if (d <= a || c >= b) return [[a, b]];
      return [...(c > a ? [[a, c] as [number, number]] : []), ...(d < b ? [[d, b] as [number, number]] : [])];
    });
  }
  return resto;
}

export type DiaDeChofer = {
  dia: string;
  horas: number;
  extras: number;
  /** Ese día tuvo parte de un viaje largo (se le aplicó el criterio). */
  largo: boolean;
  /** Ese día tiene horas estimadas (Chapelco) o una concesión sin horario. */
  estimado: boolean;
  sinHorario: boolean;
  servicios: string[];
};

const redondear = (horas: number) => Math.round(horas * 10) / 10;

/** Los días argentinos que toca un tramo; uno sin horario cuenta sólo su día. */
const diasDelTramo = (tramo: Pick<Tramo, "desde" | "hasta" | "sinHorario">) =>
  tramo.sinHorario || tramo.hasta <= tramo.desde ? [diaArgentino(tramo.desde)] : diasDelServicio({ desde: tramo.desde, hasta: tramo.hasta });

/**
 * Las horas de un chofer, día por día, dentro de `[desdeDia, hastaDia]` (AAAA-MM-DD, ambos incluidos).
 * Un servicio que cruza la medianoche se parte entre los dos días.
 */
export function horasPorDia(tramos: readonly Tramo[], config: ConfigHorasExtras, desdeDia: string, hastaDia: string): DiaDeChofer[] {
  const criterio = config.criterio ?? { modo: "punta-a-punta" as const };
  const porDia = new Map<string, { cortos: Array<[number, number]>; largos: Array<[number, number]>; tramos: Tramo[] }>();
  for (const tramo of tramos) {
    for (const dia of diasDelTramo(tramo)) {
      if (dia < desdeDia || dia > hastaDia) continue;
      const entrada = porDia.get(dia) ?? { cortos: [], largos: [], tramos: [] };
      entrada.tramos.push(tramo);
      if (!tramo.sinHorario) {
        const inicio = inicioDelDiaAR(dia);
        const pedazo: [number, number] = [Math.max(tramo.desde, inicio), Math.min(tramo.hasta, inicio + 24 * HORA)];
        (tramo.largo ? entrada.largos : entrada.cortos).push(pedazo);
      }
      porDia.set(dia, entrada);
    }
  }
  return [...porDia].sort(([a], [b]) => a.localeCompare(b)).map(([dia, { cortos, largos, tramos: delDia }]) => {
    const horasCortas = horasDeLaUnion(cortos);
    let horasLargas = horasDeLaUnion(restar(largos, cortos));
    if (criterio.modo === "tope-diario") horasLargas = Math.min(horasLargas, criterio.topeHoras);
    const horas = horasCortas + horasLargas;
    return {
      dia,
      horas: redondear(horas),
      extras: redondear(Math.max(0, horas - config.umbralDiario)),
      largo: largos.length > 0,
      estimado: delDia.some((t) => t.estimado),
      sinHorario: delDia.some((t) => t.sinHorario),
      servicios: [...new Set(delDia.map((t) => t.titulo))]
    };
  });
}

export type HorasDelMes = {
  driverId: string;
  dias: number;
  servicios: number;
  horas: number;
  extras: number;
  diasConExtras: number;
  porDia: DiaDeChofer[];
};

/** Un resumen por chofer para un rango de días (normalmente, el mes). */
export function horasDeChoferes(servicios: readonly ServicioDeJornada[], config: ConfigHorasExtras, desdeDia: string, hastaDia: string): HorasDelMes[] {
  const porChofer = new Map<string, Tramo[]>();
  for (const tramo of tramosDeChoferes(servicios)) porChofer.set(tramo.driverId, [...(porChofer.get(tramo.driverId) ?? []), tramo]);
  return [...porChofer].map(([driverId, tramos]) => {
    const porDia = horasPorDia(tramos, config, desdeDia, hastaDia);
    const clavesEnRango = new Set(tramos.filter((t) => diasDelTramo(t).some((dia) => dia >= desdeDia && dia <= hastaDia)).map((t) => t.clave));
    return {
      driverId,
      dias: porDia.length,
      servicios: clavesEnRango.size,
      horas: redondear(porDia.reduce((t, d) => t + d.horas, 0)),
      extras: redondear(porDia.reduce((t, d) => t + d.extras, 0)),
      diasConExtras: porDia.filter((d) => d.extras > 0).length,
      porDia
    };
  }).filter((chofer) => chofer.dias > 0);
}

/**
 * La plata de las horas extras: valor hora (sueldo / divisor) por el recargo. `null` si falta el
 * sueldo, el divisor o el recargo: no se inventa un valor.
 */
export function plataDeExtras(extras: number, sueldoCents: number | null, config: Pick<ConfigHorasExtras, "divisorMensual" | "recargoPct">): number | null {
  if (!sueldoCents || !config.divisorMensual || config.recargoPct == null) return null;
  const valorHora = sueldoCents / config.divisorMensual;
  return Math.round(extras * valorHora * (1 + config.recargoPct / 100));
}

/** Lee la configuración guardada (JSON en `AppSetting`) y completa lo que falte con lo por defecto. */
export function leerConfigHorasExtras(guardado: string | null): ConfigHorasExtras {
  if (!guardado) return CONFIG_HORAS_POR_DEFECTO;
  try {
    const crudo = JSON.parse(guardado) as Partial<Record<keyof ConfigHorasExtras, unknown>>;
    const numero = (valor: unknown, minimo: number, maximo: number) =>
      typeof valor === "number" && Number.isFinite(valor) && valor >= minimo && valor <= maximo ? valor : null;
    const c = crudo.criterio as { modo?: unknown; topeHoras?: unknown } | null | undefined;
    const tope = numero(c?.topeHoras, 1, 24);
    const criterio: CriterioViajeLargo | null = c?.modo === "punta-a-punta" ? { modo: "punta-a-punta" }
      : c?.modo === "tope-diario" && tope ? { modo: "tope-diario", topeHoras: tope } : null;
    return {
      criterio,
      umbralDiario: numero(crudo.umbralDiario, 1, 24) ?? CONFIG_HORAS_POR_DEFECTO.umbralDiario,
      divisorMensual: numero(crudo.divisorMensual, 1, 744),
      recargoPct: numero(crudo.recargoPct, 0, 300)
    };
  } catch {
    return CONFIG_HORAS_POR_DEFECTO;
  }
}
