/**
 * Qué odómetro de una unidad es creíble.
 *
 * El playero de YPF tipea el km a mano y se equivoca seguido: en el reporte de noviembre de una unidad
 * conviven `1`, `1000`, `2000`, `10000` con su serie real (`226.247 → 233.282`). Tomar el máximo da un
 * km inventado (se vio una unidad con 845.968 km) y tomar la mediana o la banda más repetida tampoco
 * sirve: la basura se repite más que la serie real.
 *
 * Lo único que distingue a la serie real es que **crece con el tiempo**: entre dos cargas la unidad
 * avanza unos cientos de km. Así que se busca la cadena creciente más larga, ordenada por fecha, con
 * saltos de hasta 5.000 km. Se exigen **tres** lecturas encadenadas: con dos, `1000 → 2000` (dos km
 * tipeados mal, seguidos) parece una serie. Si no las hay, el odómetro de esa unidad es inconsistente y
 * no se muestra: preferimos «sin dato» a un número inventado.
 */

/// Un salto mayor a esto entre dos cargas seguidas no es un viaje, es un km mal tipeado.
export const SALTO_MAXIMO_KM = 5_000;

/// Tres lecturas encadenadas como mínimo para creerle al reporte.
export const MINIMO_EN_SERIE = 3;

/**
 * Cuánto por debajo del km creíble de la nave puede estar una lectura de un mes (4-dic). La serie sola
 * acepta `1 → 1000 → 2000` (tres km mal tipeados que crecen) y da «1.999 km en el mes». Con el km de
 * la nave al cierre del mes como referencia, esa basura queda afuera: una nave no hace 40.000 km en
 * un mes.
 */
export const VENTANA_BAJO_REFERENCIA_KM = 40_000;

export function cercaDeLaReferencia(km: number, referenciaKm: number | null | undefined): boolean {
  return referenciaKm == null || (km >= referenciaKm - VENTANA_BAJO_REFERENCIA_KM && km <= referenciaKm + SALTO_MAXIMO_KM);
}

export type Lectura = { km: number; at: Date };

export type OdometroDeLaUnidad = {
  km: number;
  at: Date;
  /// Cuántas lecturas forman la serie consistente y cuántas había en total.
  enSerie: number;
  total: number;
};

const valida = (lectura: Lectura) => Number.isFinite(lectura.km) && lectura.km > 0;

/** La cadena creciente más larga (por fecha) con saltos de hasta 5.000 km. */
export function mejorSerie(lecturas: Lectura[]): Lectura[] {
  const ordenadas = [...lecturas].filter(valida).sort((a, b) => +a.at - +b.at);
  let mejor: Lectura[] = [];
  for (let inicio = 0; inicio < ordenadas.length; inicio += 1) {
    const cadena = [ordenadas[inicio]];
    for (let i = inicio + 1; i < ordenadas.length; i += 1) {
      const salto = ordenadas[i].km - cadena[cadena.length - 1].km;
      if (salto > 0 && salto <= SALTO_MAXIMO_KM) cadena.push(ordenadas[i]);
    }
    // Desempate por el km final: la unidad, si crece, crece.
    const mejorFinal = mejor[mejor.length - 1]?.km ?? -Infinity;
    const cadenaFinal = cadena[cadena.length - 1].km;
    if (cadena.length > mejor.length || (cadena.length === mejor.length && cadenaFinal > mejorFinal)) mejor = cadena;
  }
  return mejor;
}

/**
 * El último km creíble de la unidad. `null` si la serie del reporte no es consistente: eso significa
 * que el playero carga mal el odómetro en esa unidad y hay que pedirle que lo corrija.
 */
export function odometroActual(lecturas: Lectura[]): OdometroDeLaUnidad | null {
  const total = lecturas.filter(valida).length;
  const serie = mejorSerie(lecturas);
  if (serie.length < MINIMO_EN_SERIE) return null;
  const ultima = serie[serie.length - 1];
  return { km: ultima.km, at: ultima.at, enSerie: serie.length, total };
}

/** Km recorridos en el período según la serie consistente. `null` si no hay dos lecturas encadenadas. */
export function kmDelPeriodo(lecturas: Lectura[]): number | null {
  const serie = mejorSerie(lecturas);
  if (serie.length < MINIMO_EN_SERIE) return null;
  return serie[serie.length - 1].km - serie[0].km;
}
