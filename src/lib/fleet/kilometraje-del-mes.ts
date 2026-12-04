/**
 * Kilometraje de la flota en un mes (4-dic): cuánto anduvo cada nave, de dónde sale el dato, por qué
 * falta cuando falta, y cuándo le toca el service a este ritmo. Es la base para pensar el
 * mantenimiento preventivo.
 *
 * El km sale de tres lugares: el odómetro que anota el playero de YPF en cada carga, las lecturas que
 * se anotan en la ficha de la nave y el km de cada planilla de service. Se juntan y se busca la serie
 * creíble con `mejorSerie` (kilometraje.ts): el playero se equivoca seguido y un número suelto no
 * alcanza. Puro: recibe lecturas ya leídas.
 */
import { MINIMO_EN_SERIE, cercaDeLaReferencia, mejorSerie, type Lectura } from "./kilometraje";

export type Fuente = "YPF" | "PANEL" | "SERVICE";
export type LecturaConFuente = Lectura & { fuente: Fuente };

export type MotivoSinKm = "sin-lecturas" | "pocas-lecturas" | "inconsistente";

export type KmDelMes = {
  /** Km recorridos en el mes según la serie creíble; null si no hay una. */
  km: number | null;
  /** Km por día entre la primera y la última lectura de la serie. */
  kmPorDia: number | null;
  /** Lecturas que forman la serie y lecturas con km que había (sin contar las cargas sin odómetro). */
  enSerie: number;
  lecturas: number;
  /** Cargas de YPF del mes que no traían km. */
  cargasSinOdometro: number;
  /** Lecturas que no encajan en la serie (km mal tipeados), hasta cinco, para mostrarlas. */
  fueraDeSerie: number[];
  fuentes: Fuente[];
  motivo: MotivoSinKm | null;
};

const DIA = 86_400_000;

export function kmDelMes(lecturas: readonly LecturaConFuente[], cargasSinOdometro = 0, referenciaKm: number | null = null): KmDelMes {
  const cerca = (km: number) => cercaDeLaReferencia(km, referenciaKm);
  const anotadasTodas = lecturas.filter((l) => Number.isFinite(l.km) && l.km > 0);
  const validas = anotadasTodas.filter((l) => cerca(l.km));
  const serie = mejorSerie(validas);
  const enLaSerie = new Set(serie);
  const fueraDeSerie = anotadasTodas.filter((l) => !enLaSerie.has(l)).map((l) => l.km).slice(0, 5);
  const fuentes = [...new Set(serie.map((l) => (l as LecturaConFuente).fuente))];
  const base = { enSerie: serie.length, lecturas: anotadasTodas.length, cargasSinOdometro, fueraDeSerie, fuentes };

  if (serie.length < MINIMO_EN_SERIE) {
    const motivo: MotivoSinKm = anotadasTodas.length === 0 ? "sin-lecturas" : anotadasTodas.length < MINIMO_EN_SERIE ? "pocas-lecturas" : "inconsistente";
    // Sin serie, todas las lecturas son sospechosas: se muestran tal cual vinieron, en orden.
    const anotadas = [...anotadasTodas].sort((x, y) => +x.at - +y.at).map((l) => l.km).slice(0, 5);
    return { ...base, fueraDeSerie: anotadas, km: null, kmPorDia: null, motivo };
  }
  const primera = serie[0], ultima = serie[serie.length - 1];
  const km = ultima.km - primera.km;
  const dias = (+ultima.at - +primera.at) / DIA;
  return { ...base, km, kmPorDia: dias >= 1 ? km / dias : null, motivo: null };
}

/** Por qué una nave no tiene km del mes, en palabras de la oficina. */
export function textoDelMotivo(dato: Pick<KmDelMes, "motivo" | "lecturas" | "cargasSinOdometro" | "fueraDeSerie">): string | null {
  const sinKm = dato.cargasSinOdometro ? ` ${dato.cargasSinOdometro === 1 ? "Una carga vino" : `${dato.cargasSinOdometro} cargas vinieron`} sin km.` : "";
  switch (dato.motivo) {
    case "sin-lecturas":
      return dato.cargasSinOdometro ? `Cargó en YPF pero el playero no anotó el km.${sinKm}` : "No cargó con la tarjeta YPF este mes ni tiene km anotado en la ficha.";
    case "pocas-lecturas":
      return `Sólo ${dato.lecturas === 1 ? "una lectura" : `${dato.lecturas} lecturas`} de km: hacen falta 3 para creerle.${sinKm}`;
    case "inconsistente":
      return `Los km anotados no forman una serie (${dato.fueraDeSerie.map((km) => km.toLocaleString("es-AR")).join(", ")}…): el playero los tipea mal.${sinKm}`;
    default:
      return null;
  }
}

/**
 * Cuántos días faltan para el próximo service al ritmo del mes. null si falta el ritmo o el dato del
 * service; 0 si ya se pasó.
 */
export function diasHastaService(faltanKm: number | null, kmPorDia: number | null): number | null {
  if (faltanKm == null || !kmPorDia || kmPorDia <= 0) return null;
  return faltanKm <= 0 ? 0 : Math.ceil(faltanKm / kmPorDia);
}
