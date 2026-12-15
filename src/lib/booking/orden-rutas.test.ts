import { describe, expect, it } from "vitest";
import { ordenarRutasPorCorredor, vanDeAParesIdaYVuelta } from "./orden-rutas";

const r = (from: string, to: string) => ({ from, to });
const texto = (rutas: { from: string; to: string }[]) => rutas.map((x) => `${x.from} → ${x.to}`);

describe("ordenarRutasPorCorredor", () => {
  it("va por tramo y pone cada ida seguida de su vuelta: SMA–Traful y después Traful–VLA", () => {
    const desordenadas = [
      r("Villa La Angostura", "Villa Traful"),
      r("San Martín de los Andes", "Villa Traful"),
      r("Villa Traful", "Villa La Angostura"),
      r("Villa Traful", "San Martín de los Andes")
    ];
    expect(texto(ordenarRutasPorCorredor(desordenadas))).toEqual([
      "San Martín de los Andes → Villa Traful",
      "Villa Traful → San Martín de los Andes",
      "Villa Traful → Villa La Angostura",
      "Villa La Angostura → Villa Traful"
    ]);
  });

  it("deja al final, en su orden, lo que no está en el corredor", () => {
    const rutas = [r("Otro Pueblo", "San Martín de los Andes"), r("Villa Traful", "San Martín de los Andes"), r("San Martín de los Andes", "Otro Pueblo")];
    expect(texto(ordenarRutasPorCorredor(rutas))).toEqual([
      "Villa Traful → San Martín de los Andes",
      "Otro Pueblo → San Martín de los Andes",
      "San Martín de los Andes → Otro Pueblo"
    ]);
  });

  it("ordena objetos que traen la ruta adentro (como las salidas de la home)", () => {
    const servicios = [{ ruta: r("Villa Traful", "San Martín de los Andes") }, { ruta: r("San Martín de los Andes", "Villa Traful") }];
    expect(ordenarRutasPorCorredor(servicios, (s) => s.ruta).map((s) => s.ruta.to)).toEqual(["Villa Traful", "San Martín de los Andes"]);
  });
});

describe("vanDeAParesIdaYVuelta", () => {
  const corredor = [
    r("San Martin de los Andes", "Aeropuerto Chapelco (CPC)"),
    r("Aeropuerto Chapelco (CPC)", "San Martín de los Andes"),
    r("San Martín de los Andes", "Villa Traful"),
    r("Villa Traful", "San Martin de los Andes"),
    r("Villa Traful", "Villa La Angostura"),
    r("Villa La Angostura", "Villa Traful")
  ];

  it("reconoce los tres tramos de La Araucana, con o sin tilde en San Martín", () => {
    expect(vanDeAParesIdaYVuelta(corredor)).toBe(true);
  });

  it("no arma columnas si a un tramo le falta la vuelta o la lista es impar", () => {
    expect(vanDeAParesIdaYVuelta(corredor.slice(0, 5))).toBe(false);
    expect(vanDeAParesIdaYVuelta([corredor[0], corredor[2], corredor[1], corredor[3]])).toBe(false);
  });

  it("con menos de dos tramos no hace falta: la grilla de siempre alcanza", () => {
    expect(vanDeAParesIdaYVuelta(corredor.slice(0, 2))).toBe(false);
    expect(vanDeAParesIdaYVuelta([])).toBe(false);
  });
});
