import { describe, expect, it } from "vitest";
import { diasHastaService, kmDelMes, textoDelMotivo, type LecturaConFuente } from "./kilometraje-del-mes";

const dia = (n: number) => new Date(Date.UTC(2026, 10, n, 13));
const ypf = (km: number, n: number): LecturaConFuente => ({ km, at: dia(n), fuente: "YPF" });

describe("Kilometraje del mes", () => {
  it("toma la serie creíble y deja afuera los km mal tipeados", () => {
    const dato = kmDelMes([ypf(226_000, 1), ypf(1000, 3), ypf(227_200, 5), ypf(10_000, 8), ypf(229_000, 11), { km: 230_500, at: dia(21), fuente: "PANEL" }]);
    expect(dato.km).toBe(4_500);
    expect(dato.kmPorDia).toBe(225);
    expect(dato.enSerie).toBe(4);
    expect(dato.fueraDeSerie).toEqual([1000, 10_000]);
    expect(dato.fuentes).toEqual(["YPF", "PANEL"]);
    expect(dato.motivo).toBeNull();
  });

  it("dice por qué no hay km: sin lecturas, pocas o inconsistentes", () => {
    expect(kmDelMes([], 3).motivo).toBe("sin-lecturas");
    expect(textoDelMotivo(kmDelMes([], 3))).toBe("Cargó en YPF pero el playero no anotó el km. 3 cargas vinieron sin km.");
    expect(textoDelMotivo(kmDelMes([]))).toBe("No cargó con la tarjeta YPF este mes ni tiene km anotado en la ficha.");
    expect(textoDelMotivo(kmDelMes([ypf(150_000, 2), ypf(150_400, 9)], 1))).toBe("Sólo 2 lecturas de km: hacen falta 3 para creerle. Una carga vino sin km.");
    const basura = kmDelMes([ypf(1, 2), ypf(10_000, 4), ypf(2000, 6), ypf(1, 9)]);
    expect(basura.motivo).toBe("inconsistente");
    expect(textoDelMotivo(basura)).toBe("Los km anotados no forman una serie (1, 10.000, 2.000, 1…): el playero los tipea mal.");
  });

  it("con el km actual de la nave, tres km mal tipeados que crecen no pasan por serie", () => {
    const tipeados = [ypf(1, 2), ypf(1000, 5), ypf(2000, 9), ypf(1, 12)];
    expect(kmDelMes(tipeados).km).toBe(1999);
    const conReferencia = kmDelMes(tipeados, 0, 158_000);
    expect(conReferencia.km).toBeNull();
    expect(conReferencia.motivo).toBe("inconsistente");
    expect(kmDelMes([ypf(150_000, 1), ypf(151_000, 9), ypf(152_000, 20)], 0, 158_000).km).toBe(2000);
  });

  it("proyecta los días hasta el service al ritmo del mes", () => {
    expect(diasHastaService(1_000, 225)).toBe(5);
    expect(diasHastaService(-300, 225)).toBe(0);
    expect(diasHastaService(1_000, null)).toBeNull();
    expect(diasHastaService(null, 200)).toBeNull();
  });
});
