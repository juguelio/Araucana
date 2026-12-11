import { describe, expect, it } from "vitest";
import { ordenarRutasPorCorredor } from "./orden-rutas";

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
