import { lotesDelCartel, normalizarDistribucion, type DistribucionCartel, type NombreCartel } from "./distribucion";
export { nombresDelCartel } from "./distribucion";

/**
 * El cartel del arribo lleva el logo y la bienvenida centrados sobre los nombres.
 * Se arma por vuelo o por reserva, en A4 horizontal o vertical.
 *
 * El tamaño se estima sumando los anchos reales de
 * las letras en Arial negrita y cada renglón ocupa 1,1. Si no entra en una columna, prueba con dos.
 */

/** En mm, según cartel.css. Del alto de 210 se reservan 16 para los márgenes,
 * 99 para el encabezado, 5 para el pie y 2 de separación. */
export const ZONA = { ancho: 265, alto: 88 };
const ALTO_ACOMPANANTES = 13;
export type Orientacion = "horizontal" | "vertical";
export type DisenoCartel = {
  orientacion: Orientacion;
  logoMm: number;
  bienvenidaPt: number;
  nombresPt: number | null;
  individuales: Record<string, number>;
  distribucion: DistribucionCartel | null;
};

export const DISENO_INICIAL: DisenoCartel = {
  orientacion: "horizontal", logoMm: 64, bienvenidaPt: 76, nombresPt: null, individuales: {}, distribucion: null
};
export const LIMITES_NOMBRES = { min: 14, max: 180 };
const limitar = (valor: number, min: number, max: number) => Math.min(max, Math.max(min, valor));

export function papelDelCartel(orientacion: Orientacion) {
  return orientacion === "vertical" ? { ancho: 210, alto: 297 } : { ancho: 297, alto: 210 };
}

export function limitesDelEncabezado(orientacion: Orientacion) {
  const ancho = papelDelCartel(orientacion).ancho - 32;
  return {
    logoMaximo: Math.min(96, Math.floor(ancho / 2)),
    bienvenidaMaxima: Math.floor(ancho / ((anchoDelRenglon("BIENVENIDOS") + .4) * MM_POR_PUNTO))
  };
}

/** Los ajustes del navegador son opcionales. Recuperar sólo números dentro de los límites del papel. */
export function normalizarDiseno(valor: unknown): DisenoCartel {
  const datos = valor && typeof valor === "object" ? valor as Partial<DisenoCartel> : {};
  const orientacion = datos.orientacion === "vertical" ? "vertical" : "horizontal";
  const limites = limitesDelEncabezado(orientacion);
  const numero = (n: unknown, fallback: number, min: number, max: number) =>
    typeof n === "number" && Number.isFinite(n) ? limitar(n, min, max) : limitar(fallback, min, max);
  const individuales: Record<string, number> = {};
  if (datos.individuales && typeof datos.individuales === "object") {
    for (const [id, n] of Object.entries(datos.individuales)) {
      if (typeof n === "number" && Number.isFinite(n)) individuales[id] = numero(n, 60, LIMITES_NOMBRES.min, LIMITES_NOMBRES.max);
    }
  }
  return {
    orientacion,
    logoMm: numero(datos.logoMm, 64, 12, limites.logoMaximo),
    bienvenidaPt: numero(datos.bienvenidaPt, 76, 18, limites.bienvenidaMaxima),
    nombresPt: datos.nombresPt == null ? null : numero(datos.nombresPt, 60, LIMITES_NOMBRES.min, LIMITES_NOMBRES.max),
    individuales,
    distribucion: normalizarDistribucion(datos.distribucion)
  };
}

function zonaDelCartel(diseno: DisenoCartel) {
  const papel = papelDelCartel(diseno.orientacion);
  return {
    ancho: papel.ancho - 32,
    alto: ZONA.alto + papel.alto - 210 + 64 - diseno.logoMm + (76 - diseno.bienvenidaPt) * MM_POR_PUNTO
  };
}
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
/** Cantidad máxima para la distribución automática. Las hojas elegidas a mano usan el espacio disponible. */
export const NOMBRES_POR_HOJA = 8;
/** Con varios nombres en la hoja, sólo se parte el que pase de este largo. */
const LARGO_PARA_PARTIR = 22;
/** Entre un nombre y el siguiente queda un poco más de aire que entre los renglones de un mismo nombre. */
const ENTRE_NOMBRES = 0.25;

export type Grupo = { nombres: string[]; ids?: string[]; privado?: boolean; /** Pasajeros de la reserva, aunque no todos tengan nombre cargado. */ total: number };
/** `nombres`: cada uno en uno o dos renglones (un nombre largo se parte entre palabras para ir más grande). */
export type Hoja = {
  nombres: string[][]; ids: string[]; puntosPorNombre: number[]; ajustados: string[];
  sinNombre: number; puntos: number; columnas: 1 | 2; pasajeros: number;
};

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

function puntosPara(nombres: string[][], columnas: 1 | 2, altoDisponible: number, anchoDisponible = ZONA.ancho) {
  // En dos columnas cada nombre ocupa su lugar en la grilla: cuenta el más alto de cada fila.
  const filas = Array.from({ length: Math.ceil(nombres.length / columnas) }, (_, fila) =>
    Math.max(...nombres.slice(fila * columnas, (fila + 1) * columnas).map((n) => n.length)));
  const renglones = filas.reduce((total, alto) => total + alto, 0) + (filas.length - 1) * ENTRE_NOMBRES / RENGLON;
  const ancho = ((anchoDisponible - (columnas - 1) * ENTRE_COLUMNAS) / columnas) * AIRE;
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
export function medidaDelCartel(nombres: string[], conAcompanantes = false, diseno = DISENO_INICIAL, ids: string[] = [], enUnaHoja = false) {
  const zona = zonaDelCartel(diseno);
  const altoDisponible = zona.alto - (conAcompanantes ? ALTO_ACOMPANANTES : 0);
  const enteros = nombres.map((nombre) => [nombre]);
  // Con varios nombres sólo se parte uno largo: si se parten todos, no se sabe qué apellido va con qué nombre.
  const partidos = nombres.map((nombre) => nombres.length === 1 || nombre.length > LARGO_PARA_PARTIR ? enDosRenglones(nombre) : [nombre]);
  const opciones = [
    { renglones: enteros, columnas: 1 as const, peso: 1 },
    { renglones: partidos, columnas: 1 as const, peso: 1.15 },
    ...(nombres.length > 2 ? [{ renglones: enteros, columnas: 2 as const, peso: 1.15 }, { renglones: partidos, columnas: 2 as const, peso: 1.3 }] : [])
  ].map((opcion) => {
    const automatico = puntosPara(opcion.renglones, opcion.columnas, altoDisponible, zona.ancho);
    const puntos = Math.floor(Math.min(PUNTOS.maximo, Math.max(PUNTOS.minimo, automatico)));
    const puntosPorNombre = nombres.map((_, i) => diseno.individuales[ids[i]] ?? diseno.nombresPt ?? puntos);
    const ancho = (zona.ancho - (opcion.columnas - 1) * ENTRE_COLUMNAS) / opcion.columnas;
    const anchoTexto = Math.max(0.1, ...opcion.renglones.flatMap((renglones, i) =>
      renglones.map(r => anchoDelRenglon(r) * puntosPorNombre[i] * MM_POR_PUNTO)));
    const altos = opcion.renglones.map((renglones, i) => renglones.length * RENGLON * puntosPorNombre[i] * MM_POR_PUNTO);
    let alto = 0;
    for (let i = 0; i < altos.length; i += opcion.columnas) alto += Math.max(...altos.slice(i, i + opcion.columnas));
    alto += Math.max(0, Math.ceil(altos.length / opcion.columnas) - 1) * ENTRE_NOMBRES * puntos * MM_POR_PUNTO;
    const escala = Math.min(1, ancho * AIRE / anchoTexto, altoDisponible / alto);
    return { ...opcion, puntos, puntosPorNombre, escala, automatico };
  });
  // La preferencia por una columna no debe forzar al mínimo una letra que ya no entra.
  const legibles = opciones.filter(opcion => opcion.escala >= 1);
  const reducir = enUnaHoja && !legibles.length;
  const puntaje = (opcion: typeof opciones[number]) => (reducir
    ? opcion.escala * opcion.puntosPorNombre.reduce((suma, puntos) => suma + puntos, 0)
    : opcion.automatico) / opcion.peso;
  const elegida = (legibles.length ? legibles : opciones).reduce((mejor, opcion) =>
    puntaje(opcion) > puntaje(mejor) ? opcion : mejor);
  const escala = reducir ? elegida.escala : 1;
  return {
    puntos: elegida.puntos * escala, puntosPorNombre: elegida.puntosPorNombre.map(puntos => puntos * escala),
    columnas: elegida.columnas, renglones: elegida.renglones, cabe: enUnaHoja || legibles.length > 0, reducido: escala < 1
  };
}

/**
 * Las hojas a imprimir. `porReserva`: una hoja por reserva (un grupo que viaja junto busca un solo
 * cartel); si no, todos los nombres del vuelo seguidos, de a `NOMBRES_POR_HOJA`.
 * Una reserva de 3 con sólo el titular cargado dice «y 2 acompañantes».
 */
export function hojasDelCartel(grupos: Grupo[], porReserva: boolean, diseno = DISENO_INICIAL): Hoja[] {
  const hojas: Hoja[] = [];
  function imprimir(personas: NombreCartel[], total?: number, enUnaHoja = false) {
    const nombres = personas.map(p => p.texto);
    const ids = personas.map(p => p.id);
    const faltantes = Math.max(0, (total ?? nombres.length) - nombres.length);
    let inicio = 0;
    while (inicio < nombres.length) {
      // Sólo la distribución automática puede agregar hojas si el tamaño elegido no entra.
      let fin = enUnaHoja ? nombres.length : Math.min(inicio + NOMBRES_POR_HOJA, nombres.length);
      let medida = medidaDelCartel(nombres.slice(inicio, fin), fin === nombres.length && faltantes > 0, diseno, ids.slice(inicio, fin), enUnaHoja);
      while (!medida.cabe && fin > inicio + 1) {
        fin--;
        medida = medidaDelCartel(nombres.slice(inicio, fin), false, diseno, ids.slice(inicio, fin));
      }
      const ajustados = medida.reducido ? ids.slice(inicio, fin) : [];
      if (!medida.cabe && fin === inicio + 1) {
        // Un nombre aislado puede superar el ancho aun en dos renglones. Ajustarlo al papel evita cortes.
        const automatico = medidaDelCartel(nombres.slice(inicio, fin), fin === nombres.length && faltantes > 0,
          { ...diseno, nombresPt: null, individuales: {} });
        const zona = zonaDelCartel(diseno);
        const maximo = puntosPara(automatico.renglones, 1,
          zona.alto - (fin === nombres.length && faltantes > 0 ? ALTO_ACOMPANANTES : 0), zona.ancho);
        medida = { ...automatico, puntosPorNombre: [Math.max(1, Math.floor(maximo))], columnas: 1, cabe: true };
        ajustados.push(ids[inicio]);
      }
      hojas.push({
        nombres: medida.renglones, ids: ids.slice(inicio, fin), puntos: medida.puntos,
        puntosPorNombre: medida.puntosPorNombre, ajustados, columnas: medida.columnas,
        pasajeros: total ?? fin - inicio, sinNombre: fin === nombres.length ? faltantes : 0
      });
      inicio = fin;
    }
  }
  for (const lote of lotesDelCartel(grupos, porReserva, diseno.distribucion)) imprimir(lote.personas, lote.total, lote.enUnaHoja);
  return hojas;
}
