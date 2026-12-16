import { describe, it, expect } from "vitest";
import { payrollPdf } from "./working-pdf";
import { PDFDocument } from "pdf-lib";
import { empty, explicitFacts, parseValue, seed, summary } from "./working";
import type { Reference } from "./model";
describe("copia operativa", () => {
  it("sólo campos explícitos con unidad: ni horas comunes, rangos, negaciones ni condiciones", () => {
    expect(
      explicitFacts(
        "Categoría 1234/55 - 2 días vacaciones - adelanto 123,456,-",
      ),
    ).toEqual({ vacation: 200, advance: 12345600 });
    expect(
      explicitFacts(
        "3 horas extra; 2 días de vacaciones; 1 día enfermedad; 4 días paternidad; adelanto $ 1.234,50; viáticos ARS 9",
      ),
    ).toEqual({
      extra: 300,
      vacation: 200,
      illness: 100,
      paternity: 400,
      advance: 123450,
      travel: 900,
    });
    for (const t of [
      "8 horas",
      "enfermedad",
      "sin 4 días paternidad",
      "2-3 días vacaciones",
      "1 día enfermedad; 2 días enfermedad",
      "adelanto 25",
    ])
      expect(explicitFacts(t)).toEqual({});
  });
  it("permite nómina interna parcial con destinos pendientes, nunca la llama acreditación", async () => {
    const w = {
      revision: 0,
      hashes: [],
      people: [
        {
          id: "x",
          name: "Confirmada",
          values: { ...empty(), bpn: 300 },
          bank: true,
          sources: [],
        },
        {
          id: "y",
          name: "Pendiente",
          values: empty(),
          bank: true,
          sources: [],
        },
      ],
    };
    expect(summary(w)).toMatchObject({ pending: 1, total: 300 });
    expect(
      (await PDFDocument.load(await payrollPdf("2042-04", w))).getPageCount(),
    ).toBe(1);
  });
  it("distingue nulos, ceros y límites", () => {
    expect(parseValue("", "extra")).toBe(null);
    expect(parseValue("0", "extra")).toBe(0);
    expect(parseValue("1,75", "extra")).toBe(175);
    expect(() => parseValue("32", "vacation")).toThrow();
    expect(() => parseValue("-1", "bpn")).toThrow();
  });
  it("no une homónimos ambiguos, no agrega controles ni rellena BPN desde el archivo", () => {
    const line = (row: number, v: number | null) => ({
      name: "Ejemplo",
      row,
      group: "BPN",
      values: [v, null, v],
    });
    const ref: Reference = {
      novedades: { hash: "a", lines: [] },
      distribucion: {
        hash: "b",
        lines: [
          line(2, 500),
          line(3, null),
          { ...line(4, 500), control: true },
        ],
      },
      bpn: { hash: "c", lines: [line(5, 800)] },
    };
    const w = seed(ref);
    expect(w.people).toHaveLength(2);
    expect(summary(w)).toMatchObject({ total: 500, pending: 1 });
    expect(w.people[0].values).toEqual({ ...empty(), bpn: 500 });
    expect(ref.distribucion.lines[0].values).toEqual([500, null, 500]);
  });
});
