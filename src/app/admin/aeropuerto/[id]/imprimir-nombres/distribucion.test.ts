import { describe, expect, it } from "vitest";
import { DISENO_INICIAL, hojasDelCartel, normalizarDiseno, type Grupo } from "./cartel";
import { asignarNombre, lotesDelCartel, normalizarDistribucion } from "./distribucion";

const grupos: Grupo[] = [
  { nombres: ["Ana Ruiz", "Luis Díaz"], ids: ["a", "b"], total: 2 },
  { nombres: ["Ana Ruiz"], ids: ["privado"], total: 3, privado: true },
  { nombres: ["Juan Cruz"], ids: ["c"], total: 1 }
];
const ids = (hojas: ReturnType<typeof hojasDelCartel>) => hojas.map(hoja => hoja.ids);

describe("distribución del cartel", () => {
  it("separa cada traslado privado y reúne a los pasajeros del servicio compartido", () => {
    const hojas = hojasDelCartel(grupos, false);
    expect(ids(hojas)).toEqual([["a", "b", "c"], ["privado"]]);
    expect(hojas.map(hoja => hoja.sinNombre)).toEqual([0, 2]);
    expect(ids(hojasDelCartel(grupos, true))).toEqual([["a", "b"], ["privado"], ["c"]]);
  });

  it("permite elegir un nombre para una hoja propia y sumar otro a esa hoja", () => {
    const separada = asignarNombre([["a", "b", "c"], ["privado"]], [], "b", "nueva");
    const juntas = asignarNombre(separada.hojas, separada.excluidos, "c", 2);
    const hojas = hojasDelCartel(grupos, false, { ...DISENO_INICIAL, distribucion: juntas });
    expect(ids(hojas)).toEqual([["a"], ["privado"], ["b", "c"]]);
    expect(hojas[1].sinNombre).toBe(2);
  });

  it("elimina las hojas vacías y permite no imprimir un nombre y volver a incluirlo", () => {
    const omitida = asignarNombre([["a"], ["b", "c"], ["privado"]], [], "a", "excluir");
    expect(omitida).toEqual({ hojas: [["b", "c"], ["privado"]], excluidos: ["a"] });
    const recuperada = asignarNombre(omitida.hojas, omitida.excluidos, "a", 1);
    expect(ids(hojasDelCartel(grupos, false, { ...DISENO_INICIAL, distribucion: recuperada })))
      .toEqual([["b", "c"], ["privado", "a"]]);
  });

  it("distingue nombres iguales y conserva la asignación al guardar los ajustes", () => {
    const diseno = normalizarDiseno(JSON.parse(JSON.stringify({
      ...DISENO_INICIAL, distribucion: { hojas: [["privado"], ["a", "c"]], excluidos: ["b"] }
    })));
    expect(ids(hojasDelCartel(grupos, false, diseno))).toEqual([["privado"], ["a", "c"]]);
  });

  it("un nombre agregado después queda visible sin alterar las hojas guardadas", () => {
    const distribucion = { hojas: [["c"], ["a"]], excluidos: ["b", "privado"] };
    const actualizados = [...grupos, { nombres: ["María Ríos"], ids: ["nueva"], total: 1 }];
    expect(ids(hojasDelCartel(actualizados, false, { ...DISENO_INICIAL, distribucion })))
      .toEqual([["c"], ["a"], ["nueva"]]);
  });

  it("respeta una hoja con más de ocho nombres elegidos cuando entran en el papel", () => {
    const ids = Array.from({ length: 9 }, (_, i) => `n${i}`);
    const nombres = ids.map((_, i) => `Ana Ruiz ${i}`);
    const hojas = hojasDelCartel([{ nombres, ids, total: 9 }], false, {
      ...DISENO_INICIAL, distribucion: { hojas: [ids], excluidos: [] }
    });
    expect(hojas).toHaveLength(1);
    expect(hojas[0].ids).toEqual(ids);
  });

  it("respeta la hoja asignada aunque tenga que reducir los tamaños elegidos", () => {
    const diseno = {
      ...DISENO_INICIAL,
      nombresPt: 80,
      individuales: { c: 120 },
      distribucion: { hojas: [["a", "c", "privado"]], excluidos: ["b"] }
    };
    const hojas = hojasDelCartel(grupos, false, normalizarDiseno(JSON.parse(JSON.stringify(diseno))));
    expect(ids(hojas)).toEqual([["a", "c", "privado"]]);
    const [hoja] = hojas;
    expect(hoja.sinNombre).toBe(2);
    expect(hoja.ajustados).toEqual(hoja.ids);
    expect(hoja.puntosPorNombre[0]).toBeLessThan(80);
    expect(hoja.puntosPorNombre[1] / hoja.puntosPorNombre[0]).toBeCloseTo(1.5);
  });

  it("ignora pasajeros borrados y asignaciones repetidas sin crear hojas vacías", () => {
    const distribucion = normalizarDistribucion({ hojas: [["borrado"], ["a", "a"], ["a", "privado"]], excluidos: ["b", "c", "c"] })!;
    expect(ids(hojasDelCartel(grupos, false, { ...DISENO_INICIAL, distribucion }))).toEqual([["a"], ["privado"]]);
    expect(normalizarDistribucion({ hojas: "dañado" })).toBeNull();
  });

  it("puede excluir todos los nombres y recuperar un cartel sin páginas en blanco", () => {
    const excluidos = grupos.flatMap(grupo => grupo.ids!);
    const distribucion = { hojas: [], excluidos };
    expect(lotesDelCartel(grupos, false, distribucion)).toEqual([]);
    const recuperada = asignarNombre([], excluidos, "privado", "nueva");
    const hojas = hojasDelCartel(grupos, false, { ...DISENO_INICIAL, distribucion: recuperada });
    expect(ids(hojas)).toEqual([["privado"]]);
    expect(hojas[0].sinNombre).toBe(2);
  });
});
