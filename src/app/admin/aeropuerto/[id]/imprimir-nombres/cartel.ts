/**
 * El cartel del arribo lleva el logo y la bienvenida centrados sobre los nombres.
 * Se arma por vuelo o por reserva, con tantas hojas A4 horizontales como hagan falta.
 *
 * El tamaño se estima sin medir el texto (se imprime desde el servidor): se suman los anchos reales de
 * las letras en Arial negrita y cada renglón ocupa 1,1. Si no entra en una columna, prueba con dos.
 */

/** En mm, según cartel.css. Del alto de 210 se reservan 16 para los márgenes,
 * 99 para el encabezado, 5 para el pie y 2 de separación. */
export const ZONA = { ancho: 265, alto: 88 };
const ALTO_ACOMPANANTES = 13;
/**
 * Ancho de cada letra en Arial negrita, en em, medido en Chrome con el texto en mayúsculas (que es como
 * se imprime). Con un promedio fijo de 0,7 por letra los nombres con M, O o W quedaban cortos de cálculo
 * —«Montenegro» promedia 0,73— y el apellido se cortaba contra el borde de la hoja.
 */
const ANCHO_DE_LETRA: Record<string, number> = {
  A: 0.722, B: 0.722, C: 0.722, D: 0.722, E: 0.667, F: 0.611, G: 0.778, H: 0.722, I: 0.278, J: 0.556,
  K: 0.722, L: 0.611, M: 0.833, N: 0.722, O: 0.778, P: 0.667, Q: 0.778, R: 0.722, S: 0.667, T: 0.611,
  U: 0.722, V: 0.667, W: 0.944, X: 0.667, Y: 0.667, Z: 0.611,
  Á: 0.722, É: 0.667, Í: 0.278, Ó: 0.778, Ú: 0.722, Ü: 0.722, Ñ: 0.722,
  " ": 0.278, ".": 0.278, ",": 0.278, "-": 0.333, "'": 0.191
};
/** Lo que no esté en la tabla se mide como la letra más ancha: el nombre sale más chico, nunca cortado. */
const ANCHO_DESCONOCIDO = 0.944;
/**
 * El renglón tiene que entrar con aire. Las medidas son de Arial; si el navegador que imprime no la tiene
 * cae en otra sans (DejaVu, por ejemplo) que ocupa ~4 % más, y con el texto pegado al borde se corta.
 */
const AIRE = 0.92;
const RENGLON = 1.1;
const ENTRE_COLUMNAS = 12;
const MM_POR_PUNTO = 0.3528;
export const PUNTOS = { maximo: 140, minimo: 22 };
/** Más nombres que esto en una hoja ya no se leen de lejos: siguen en otra hoja. */
export const NOMBRES_POR_HOJA = 8;
/** Con varios nombres en la hoja, sólo se parte el que pase de este largo. */
const LARGO_PARA_PARTIR = 22;
/** Entre un nombre y el siguiente queda un poco más de aire que entre los renglones de un mismo nombre. */
const ENTRE_NOMBRES = 0.25;

export type Grupo = { nombres: string[]; /** Pasajeros de la reserva, aunque no todos tengan nombre cargado. */ total: number };
/** `nombres`: cada uno en uno o dos renglones (un nombre largo se parte entre palabras para ir más grande). */
export type Hoja = { nombres: string[][]; sinNombre: number; puntos: number; columnas: 1 | 2; pasajeros: number };

/** «María de los Ángeles Fernández» → dos renglones parejos, cortando entre palabras. */
export function enDosRenglones(nombre: string): string[] {
  const palabras = nombre.split(" ");
  if (palabras.length < 2) return [nombre];
  let mejor = [nombre], largo = nombre.length;
  for (let corte = 1; corte < palabras.length; corte++) {
    const renglones = [palabras.slice(0, corte).join(" "), palabras.slice(corte).join(" ")];
    const mayor = Math.max(...renglones.map((r) => r.length));
    if (mayor < largo) { mejor = renglones; largo = mayor; }
  }
  return mejor;
}

/** Lo que ocupa un renglón, en em: la suma de sus letras (mayúsculas, como se imprime). */
export function anchoDelRenglon(renglon: string): number {
  let ancho = 0;
  for (const letra of renglon.toUpperCase()) ancho += ANCHO_DE_LETRA[letra] ?? ANCHO_DESCONOCIDO;
  return ancho;
}

function puntosPara(nombres: string[][], columnas: 1 | 2, altoDisponible: number) {
  // En dos columnas cada nombre ocupa su lugar en la grilla: cuenta el más alto de cada fila.
  const filas = Array.from({ length: Math.ceil(nombres.length / columnas) }, (_, fila) =>
    Math.max(...nombres.slice(fila * columnas, (fila + 1) * columnas).map((n) => n.length)));
  const renglones = filas.reduce((total, alto) => total + alto, 0) + (filas.length - 1) * ENTRE_NOMBRES / RENGLON;
  const ancho = ((ZONA.ancho - (columnas - 1) * ENTRE_COLUMNAS) / columnas) * AIRE;
  const anchoTexto = Math.max(...nombres.flat().map(anchoDelRenglon), 0.1);
  const porAlto = altoDisponible / (renglones * RENGLON);
  const porAncho = ancho / anchoTexto;
  return Math.min(porAlto, porAncho) / MM_POR_PUNTO;
}

/**
 * El tamaño (en puntos), las columnas y los renglones para que esos nombres llenen la hoja sin cortarse.
 * Prueba cada nombre entero o partido en dos renglones, en una o dos columnas, y se queda con la letra
 * más grande (partir o pasar a dos columnas tiene que ganar al menos un 15 %: entero y en una se lee mejor).
 */
export function medidaDelCartel(nombres: string[], conAcompanantes = false) {
  const altoDisponible = ZONA.alto - (conAcompanantes ? ALTO_ACOMPANANTES : 0);
  const enteros = nombres.map((nombre) => [nombre]);
  // Con varios nombres sólo se parte uno largo: si se parten todos, no se sabe qué apellido va con qué nombre.
  const partidos = nombres.map((nombre) => nombres.length === 1 || nombre.length > LARGO_PARA_PARTIR ? enDosRenglones(nombre) : [nombre]);
  const opciones = [
    { renglones: enteros, columnas: 1 as const, peso: 1 },
    { renglones: partidos, columnas: 1 as const, peso: 1.15 },
    ...(nombres.length > 2 ? [{ renglones: enteros, columnas: 2 as const, peso: 1.15 }, { renglones: partidos, columnas: 2 as const, peso: 1.3 }] : [])
  ].map((opcion) => ({ ...opcion, puntos: puntosPara(opcion.renglones, opcion.columnas, altoDisponible) }));
  // La preferencia por una columna no debe forzar al mínimo una letra que ya no entra.
  const legibles = opciones.filter(opcion => opcion.puntos >= PUNTOS.minimo);
  const elegida = (legibles.length ? legibles : opciones).reduce((mejor, opcion) =>
    opcion.puntos / opcion.peso > mejor.puntos / mejor.peso ? opcion : mejor);
  const puntos = Math.floor(Math.min(PUNTOS.maximo, Math.max(PUNTOS.minimo, elegida.puntos)));
  return { puntos, columnas: elegida.columnas, renglones: elegida.renglones, cabe: legibles.length > 0 };
}

/**
 * Las hojas a imprimir. `porReserva`: una hoja por reserva (un grupo que viaja junto busca un solo
 * cartel); si no, todos los nombres del vuelo seguidos, de a `NOMBRES_POR_HOJA`.
 * Una reserva de 3 con sólo el titular cargado dice «y 2 acompañantes».
 */
export function hojasDelCartel(grupos: Grupo[], porReserva: boolean): Hoja[] {
  const hojas: Hoja[] = [];
  function imprimir(nombres: string[], total?: number) {
    const faltantes = Math.max(0, (total ?? nombres.length) - nombres.length);
    let inicio = 0;
    while (inicio < nombres.length) {
      // Si ni en dos columnas entran al tamaño mínimo, el último nombre pasa a la hoja siguiente.
      let fin = Math.min(inicio + NOMBRES_POR_HOJA, nombres.length);
      let medida = medidaDelCartel(nombres.slice(inicio, fin), fin === nombres.length && faltantes > 0);
      while (!medida.cabe && fin > inicio + 1) {
        fin--;
        medida = medidaDelCartel(nombres.slice(inicio, fin));
      }
      hojas.push({
        nombres: medida.renglones, puntos: medida.puntos, columnas: medida.columnas,
        pasajeros: total ?? fin - inicio, sinNombre: fin === nombres.length ? faltantes : 0
      });
      inicio = fin;
    }
  }
  if (porReserva) grupos.forEach(grupo => imprimir(grupo.nombres, grupo.total));
  else imprimir(grupos.flatMap(grupo => grupo.nombres));
  return hojas;
}
