/**
 * Cómo se arma el cartel de bienvenida del arribo (3-dic): una hoja A4 apaisada por reserva, con los
 * nombres lo más grandes que entren. El pasajero busca su nombre entre otros carteles a varios metros:
 * el nombre manda; el logo y «Bienvenidos» quedan arriba, más chicos.
 *
 * El tamaño se estima sin medir el texto (se imprime desde el servidor): cada letra mayúscula de Arial
 * en negrita ocupa como mucho ~0,72 de su alto, y cada renglón 1,1. Si no entra en una columna, prueba
 * con dos.
 */

/** La zona de nombres de la hoja apaisada, en mm (A4 297 × 210, sin márgenes, logo y pie). */
export const ZONA = { ancho: 265, alto: 122 };
const ANCHO_LETRA = 0.7;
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

function puntosPara(nombres: string[][], columnas: 1 | 2) {
  // En dos columnas cada nombre ocupa su lugar en la grilla: cuenta el más alto de cada fila.
  const filas = Array.from({ length: Math.ceil(nombres.length / columnas) }, (_, fila) =>
    Math.max(...nombres.slice(fila * columnas, (fila + 1) * columnas).map((n) => n.length)));
  const renglones = filas.reduce((total, alto) => total + alto, 0) + (filas.length - 1) * ENTRE_NOMBRES / RENGLON;
  const ancho = (ZONA.ancho - (columnas - 1) * ENTRE_COLUMNAS) / columnas;
  const largo = Math.max(...nombres.flat().map((renglon) => renglon.length), 1);
  const porAlto = ZONA.alto / (renglones * RENGLON);
  const porAncho = ancho / (largo * ANCHO_LETRA);
  return Math.min(porAlto, porAncho) / MM_POR_PUNTO;
}

/**
 * El tamaño (en puntos), las columnas y los renglones para que esos nombres llenen la hoja sin cortarse.
 * Prueba cada nombre entero o partido en dos renglones, en una o dos columnas, y se queda con la letra
 * más grande (partir o pasar a dos columnas tiene que ganar al menos un 15 %: entero y en una se lee mejor).
 */
export function medidaDelCartel(nombres: string[]): { puntos: number; columnas: 1 | 2; renglones: string[][] } {
  const enteros = nombres.map((nombre) => [nombre]);
  // Con varios nombres sólo se parte uno largo: si se parten todos, no se sabe qué apellido va con qué nombre.
  const partidos = nombres.map((nombre) => nombres.length === 1 || nombre.length > LARGO_PARA_PARTIR ? enDosRenglones(nombre) : [nombre]);
  const opciones = [
    { renglones: enteros, columnas: 1 as const, peso: 1 },
    { renglones: partidos, columnas: 1 as const, peso: 1.15 },
    ...(nombres.length > 2 ? [{ renglones: enteros, columnas: 2 as const, peso: 1.15 }, { renglones: partidos, columnas: 2 as const, peso: 1.3 }] : [])
  ].map((opcion) => ({ ...opcion, puntos: puntosPara(opcion.renglones, opcion.columnas) }));
  const elegida = opciones.reduce((mejor, opcion) => opcion.puntos / opcion.peso > mejor.puntos / mejor.peso ? opcion : mejor);
  const puntos = Math.floor(Math.min(PUNTOS.maximo, Math.max(PUNTOS.minimo, elegida.puntos)));
  return { puntos, columnas: elegida.columnas, renglones: elegida.renglones };
}

/**
 * Las hojas a imprimir. `porReserva`: una hoja por reserva (un grupo que viaja junto busca un solo
 * cartel); si no, todos los nombres del vuelo seguidos, de a `NOMBRES_POR_HOJA`.
 * Una reserva de 3 con sólo el titular cargado dice «y 2 acompañantes».
 */
export function hojasDelCartel(grupos: Grupo[], porReserva: boolean): Hoja[] {
  const partir = (nombres: string[]) => Array.from({ length: Math.ceil(nombres.length / NOMBRES_POR_HOJA) },
    (_, index) => nombres.slice(index * NOMBRES_POR_HOJA, (index + 1) * NOMBRES_POR_HOJA));
  const lotes = porReserva
    ? grupos.filter((grupo) => grupo.nombres.length).flatMap((grupo) => partir(grupo.nombres).map((nombres, index, todas) => ({
      nombres, pasajeros: grupo.total, sinNombre: index === todas.length - 1 ? Math.max(0, grupo.total - grupo.nombres.length) : 0
    })))
    : partir(grupos.flatMap((grupo) => grupo.nombres)).map((nombres) => ({
      nombres, pasajeros: nombres.length, sinNombre: 0
    }));
  return lotes.map((lote) => {
    const { puntos, columnas, renglones } = medidaDelCartel(lote.nombres);
    return { ...lote, nombres: renglones, puntos, columnas };
  });
}
