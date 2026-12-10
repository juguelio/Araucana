import { describe, expect, it } from "vitest";
import {
  DISENO_INICIAL, NOMBRES_POR_HOJA, PUNTOS, ZONA, anchoDelRenglon, enDosRenglones, hojasDelCartel, medidaDelCartel, normalizarDiseno
} from "./cartel";

/** Ancho real del renglón en em, medido en Chrome con Arial 800 y mayúsculas (que es como se imprime). */
const MEDIDOS: Record<string, number> = { Martinez: 5.166, Montenegro: 7.278, Ochoteco: 5.778 };

describe("medidaDelCartel", () => {
  it("un nombre solo va bien grande (partido en nombre y apellido), sin pasarse del ancho", () => {
    const { puntos, columnas, renglones } = medidaDelCartel(["Soledad Martinez"]);
    expect(columnas).toBe(1);
    expect(renglones).toEqual([["Soledad", "Martinez"]]);
    expect(puntos).toBeGreaterThanOrEqual(100);
    expect(MEDIDOS.Martinez * puntos * 0.3528).toBeLessThanOrEqual(ZONA.ancho);
  });

  it("los apellidos anchos (M, O, W) entran con aire: no se cortan contra el borde", () => {
    // Con 0,7 por letra estos tres se pasaban de los 265 mm de la hoja y el cliente los vio cortados.
    for (const nombre of ["Oscar Montenegro", "Marta Ochoteco"]) {
      const { puntos } = medidaDelCartel([nombre]);
      const renglon = Object.keys(MEDIDOS).find((r) => nombre.includes(r))!;
      const anchoMm = MEDIDOS[renglon] * puntos * 0.3528;
      expect(anchoMm).toBeLessThanOrEqual(ZONA.ancho * 0.92 + 0.01);
      expect(anchoMm).toBeGreaterThan(ZONA.ancho * 0.8);
    }
  });

  it("mide letra por letra, no con un promedio", () => {
    expect(anchoDelRenglon("Ochoteco")).toBeCloseTo(5.778, 3);
    expect(anchoDelRenglon("Montenegro")).toBeCloseTo(7.278, 3);
    expect(anchoDelRenglon("www")).toBeCloseTo(3 * 0.944, 3);
    // Un carácter fuera de la tabla se mide como el más ancho: se achica de más, nunca se corta.
    expect(anchoDelRenglon("€")).toBe(0.944);
  });

  it("con más nombres achica; con muchos cortos pasa a dos columnas", () => {
    const tres = medidaDelCartel(["Norma Leal", "Segundo Muñoz", "Ines Martin"]);
    const uno = medidaDelCartel(["Norma Leal"]);
    expect(tres.puntos).toBeLessThan(uno.puntos);
    expect(medidaDelCartel(["Ana Paz", "Luis Gil", "Eva Sol", "Juan Rey", "Pía Mar", "Tom Luz", "Ema Gil", "Leo Paz"]).columnas).toBe(2);
  });

  it("un nombre largo se parte en dos renglones para ir más grande", () => {
    const largo = "María de los Ángeles Fernández Gutiérrez";
    expect(enDosRenglones(largo)).toEqual(["María de los Ángeles", "Fernández Gutiérrez"]);
    const medida = medidaDelCartel([largo, "Juan Cruz Fernández"]);
    // Sólo el largo: el otro queda entero, para que se sepa qué apellido va con qué nombre.
    expect(medida.renglones).toEqual([["María de los Ángeles", "Fernández Gutiérrez"], ["Juan Cruz Fernández"]]);
    expect(medida.puntos).toBeGreaterThan(40);
  });

  it("nunca baja del mínimo legible", () => {
    expect(medidaDelCartel(["Ma" + "x".repeat(200)]).puntos).toBe(PUNTOS.minimo);
  });
});

describe("ajustes de impresión", () => {
  const grupos = [{ nombres: ["Ana Ruiz", "Luis Díaz", "Juan Cruz", "Ana Ruiz"], ids: ["a", "b", "c", "d"], total: 6 }];

  it("aplica un tamaño común y permite distinguir dos pasajeros con el mismo nombre", () => {
    const hojas = hojasDelCartel(grupos, true, { ...DISENO_INICIAL, nombresPt: 32, individuales: { d: 72 } });
    const puntos = Object.fromEntries(hojas.flatMap(hoja => hoja.ids.map((id, i) => [id, hoja.puntosPorNombre[i]])));
    expect(puntos).toEqual({ a: 32, b: 32, c: 32, d: 72 });
    expect(hojas.flatMap(hoja => hoja.nombres.map(nombre => nombre.join(" ")))).toEqual(grupos[0].nombres);
    expect(hojas[0].pasajeros).toBe(6);
  });

  it("reparte los nombres grandes en más hojas sin reducir el tamaño pedido", () => {
    const muchos = [{ nombres: Array.from({ length: 8 }, (_, i) => `Ana Ruiz ${i}`), total: 8 }];
    const hojas = hojasDelCartel(muchos, false, { ...DISENO_INICIAL, nombresPt: 80 });
    expect(hojas.length).toBeGreaterThan(1);
    expect(hojas.flatMap(hoja => hoja.puntosPorNombre).every(puntos => puntos === 80)).toBe(true);
    expect(hojas.flatMap(hoja => hoja.nombres)).toHaveLength(8);
  });

  it("avisa cuando el tamaño de un nombre aislado debe ajustarse al papel", () => {
    const hojas = hojasDelCartel([{ nombres: ["Maximiliano Rodríguez Montenegro"], ids: ["largo"], total: 1 }], false,
      { ...DISENO_INICIAL, nombresPt: 180 });
    expect(hojas[0].ajustados).toEqual(["largo"]);
    expect(hojas[0].puntosPorNombre[0]).toBeLessThan(180);
  });

  it("adapta los límites al papel vertical y recupera ajustes dañados", () => {
    const config = normalizarDiseno({ orientacion: "vertical", logoMm: 400, bienvenidaPt: 300, nombresPt: -1, individuales: { a: 32, b: "NaN" } });
    expect(config.logoMm).toBe(89);
    expect(config.bienvenidaPt).toBeLessThan(76);
    expect(config.nombresPt).toBe(14);
    expect(config.individuales).toEqual({ a: 32 });
    expect(normalizarDiseno(null)).toEqual(DISENO_INICIAL);
  });
});

describe("hojasDelCartel", () => {
  const grupos = [
    { nombres: ["Soledad Martinez"], total: 3 },
    { nombres: ["Norma Leal", "Segundo Muñoz", "Ines Martin"], total: 3 },
    { nombres: [], total: 2 }
  ];

  it("por reserva: una hoja por grupo, con los nombres cargados y el total de pasajeros", () => {
    const hojas = hojasDelCartel(grupos, true);
    expect(hojas.map((hoja) => [hoja.nombres.map((n) => n.join(" ")), hoja.pasajeros])).toEqual([
      [["Soledad Martinez"], 3],
      [["Norma Leal", "Segundo Muñoz", "Ines Martin"], 3]
    ]);
  });

  it("deja lugar debajo del encabezado para ocho nombres largos", () => {
    const nombres = Array.from({ length: 8 }, () => "Daniel Santiago Rodríguez");
    const hojas = hojasDelCartel([{ nombres, total: 10 }], true);
    expect(hojas).toHaveLength(1);
    const [hoja] = hojas;
    expect(hoja.nombres.map(nombre => nombre.join(" "))).toEqual(nombres);
    expect(hoja.puntos).toBeGreaterThanOrEqual(PUNTOS.minimo);
    const filas = Array.from({ length: Math.ceil(hoja.nombres.length / hoja.columnas) }, (_, fila) => {
      const inicio = fila * hoja.columnas;
      return Math.max(...hoja.nombres.slice(inicio, inicio + hoja.columnas).map(nombre => nombre.length));
    });
    const alto = (filas.reduce((total, renglones) => total + renglones * 1.1, 0) + (filas.length - 1) * 0.25) * hoja.puntos * 0.3528;
    expect(alto).toBeLessThanOrEqual(ZONA.alto);
  });

  it("el total de pasajeros no cambia el espacio disponible para los nombres", () => {
    const nombres = Array.from({ length: 8 }, (_, i) => `Julián Antonio Weissenberg Wittgenstein ${i + 1}`);
    const hojas = hojasDelCartel([{ nombres, total: 10 }], true);
    const soloNombrados = hojasDelCartel([{ nombres, total: nombres.length }], true);
    expect(hojas.map(({ puntos, ids }) => ({ puntos, ids }))).toEqual(soloNombrados.map(({ puntos, ids }) => ({ puntos, ids })));
    expect(hojas.flatMap(hoja => hoja.nombres.map(nombre => nombre.join(" ")))).toEqual(nombres);
    expect(hojas.every(hoja => hoja.pasajeros === 10)).toBe(true);
  });

  it("por vuelo: tres reservas de uno van en el mismo cartel, no en tres", () => {
    const tres = [
      { nombres: ["Ana Ruiz"], total: 1 },
      { nombres: ["Beto Sosa"], total: 1 },
      { nombres: ["Caro Diaz"], total: 1 }
    ];
    const hojas = hojasDelCartel(tres, false);
    expect(hojas).toHaveLength(1);
    expect(hojas[0].nombres.map((nombre) => nombre.join(" "))).toEqual(["Ana Ruiz", "Beto Sosa", "Caro Diaz"]);
  });

  it("todos juntos: seguidos, de a varias por hoja", () => {
    expect(hojasDelCartel(grupos, false).map((hoja) => hoja.nombres.map((n) => n.join(" ")))).toEqual([["Soledad Martinez", "Norma Leal", "Segundo Muñoz", "Ines Martin"]]);
    const muchos = Array.from({ length: NOMBRES_POR_HOJA + 2 }, (_, i) => `Pasajero ${i + 1}`);
    expect(hojasDelCartel([{ nombres: muchos, total: muchos.length }], false).map((hoja) => hoja.nombres.length)).toEqual([NOMBRES_POR_HOJA, 2]);
  });
});
