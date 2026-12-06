import { describe, expect, it } from "vitest";
import { cercaDeLaReferencia, kmCreible, kmDelPeriodo, odometroActual, referenciaDeKm } from "./kilometraje";

const dia = (n: number) => new Date(`2026-11-${String(n).padStart(2, "0")}T12:00:00Z`);
const serie = (kms: number[]) => kms.map((km, indice) => ({ km, at: dia(indice + 1) }));

describe("odómetro creíble de la unidad", () => {
  it("con el reporte real de noviembre sigue la serie que crece e ignora los km tipeados mal", () => {
    // AD895BJ: la basura (1234, 1000, 100000, 54245, 10100) está intercalada con la serie real.
    const lecturas = serie([226_247, 226_737, 1_234, 1_000, 227_146, 100_000, 228_608, 54_245, 1_234, 10_100, 151_126, 230_503, 230_880, 241_443, 232_158, 1_234, 233_282]);
    const odometro = odometroActual(lecturas);
    expect(odometro?.km).toBe(233_282);
    expect(odometro?.total).toBe(lecturas.length);
  });

  it("no inventa km cuando la serie de la unidad es inconsistente", () => {
    // AA724ZR real: los valores salen desordenados y no encadenan.
    const lecturas = serie([2_000, 248_710, 1, 10_000, 67_648, 20_088, 10_000, 2_000, 1_000, 200_000, 2_000, 96_588, 2_000, 2_000, 1_234]);
    expect(odometroActual(lecturas)).toBeNull();
    expect(kmDelPeriodo(lecturas)).toBeNull();
  });

  it("en una serie limpia devuelve el último km y los km del período", () => {
    const lecturas = serie([431_608, 431_996, 432_339, 434_001]);
    expect(odometroActual(lecturas)?.km).toBe(434_001);
    expect(kmDelPeriodo(lecturas)).toBe(434_001 - 431_608);
  });

  it("dos lecturas encadenadas tampoco alcanzan: pueden ser dos errores seguidos", () => {
    expect(odometroActual(serie([486_612]))).toBeNull();
    expect(odometroActual(serie([1_000, 2_000]))).toBeNull();
  });

  it("sin lecturas válidas no hay dato", () => {
    expect(odometroActual([])).toBeNull();
    expect(odometroActual(serie([0, -5]))).toBeNull();
  });
});

describe("km de referencia con las tres fuentes", () => {
  const ypf = serie([1, 1_000, 2_000]);
  const service = (km: number | null, n: number) => ({ km, at: dia(n) });

  it("un service pisa la basura: la serie de tres km mal tipeados no es referencia", () => {
    // Repro de la verificación de #531: tres cargas en noviembre (1, 1000, 2000) y un service en
    // 145.000 del 15/10. Sólo con YPF la referencia era 2.000 y las tres basuras «formaban serie».
    const referencia = referenciaDeKm(ypf, [service(145_000, 15)]);
    expect(referencia).toBe(145_000);
    expect(cercaDeLaReferencia(1, referencia)).toBe(false);
    expect(cercaDeLaReferencia(2_000, referencia)).toBe(false);
  });

  it("sin ancla, la referencia sigue saliendo de la serie del playero", () => {
    expect(referenciaDeKm(serie([226_247, 227_146, 228_608]))).toBe(228_608);
    expect(referenciaDeKm([])).toBeNull();
    expect(referenciaDeKm([], [service(null, 3), service(0, 4)])).toBeNull();
  });

  it("el km creíble junta ficha, YPF y service, y con basura sola cae en el service", () => {
    // Nave 907: tres lecturas de ficha, ninguna carga de YPF. Con una sola lectura daba «—».
    const ficha = [300_000, 301_900, 303_850].map((km, i) => ({ km, at: dia(6 + i * 10) }));
    expect(kmCreible(ficha)?.km).toBe(303_850);
    expect(kmCreible(ficha)?.enSerie).toBe(3);

    // Nave 903: sólo basura del playero y un service. El odómetro es el km del service, no 2.000.
    expect(kmCreible(ypf, [service(145_000, 15)])).toEqual({ km: 145_000, at: service(145_000, 15).at, enSerie: 0, total: 3 });
  });

  it("el km creíble no inventa nada sin serie ni ancla", () => {
    expect(kmCreible([])).toBeNull();
    expect(kmCreible(serie([1_000, 2_000]))).toBeNull();
  });
});
