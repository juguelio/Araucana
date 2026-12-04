import { describe, expect, it } from "vitest";
import { consumoPorNave } from "./consumo-por-nave";

const dia = (n: number) => new Date(`2026-11-${String(n).padStart(2, "0")}T12:00:00Z`);
const carga = (placa: string, litros: number, importe: number, odometro: number | null, nave?: { id: string; name: string; internalNumber: string | null }, diaDelMes = 10) => ({
  occurredAt: dia(diaDelMes),
  vehicleId: nave?.id ?? null,
  plate: placa,
  liters: litros,
  amountArs: importe,
  odometerKm: odometro,
  vehicle: nave ?? null
});

describe("consumo por nave", () => {
  it("suma litros y plata por unidad y saca km y costo por km", () => {
    const nave = { id: "v1", name: "Bus 244", internalNumber: "244" };
    const [fila] = consumoPorNave([
      carga("AD895BJ", 100, 500_000, 120_000, nave, 3),
      carga("AD895BJ", 50, 250_000, 120_300, nave, 12),
      carga("AD895BJ", 40, 200_000, 120_600, nave, 20)
    ]);
    expect(fila).toMatchObject({ nave: "Bus 244", interno: "244", litros: 190, importeArs: 950_000, cargas: 3, km: 600 });
    expect(fila.costoPorKm).toBe(1_583.33);
  });

  it("las cargas sin unidad no se mezclan entre patentes distintas", () => {
    const filas = consumoPorNave([carga("SIN-DATO-1", 10, 1_000, null), carga("SIN-DATO-2", 20, 2_000, null)]);
    expect(filas).toHaveLength(2);
    expect(filas.map((f) => f.nave).sort()).toEqual(["Sin unidad (SIN-DATO-1)", "Sin unidad (SIN-DATO-2)"]);
  });

  it("sin dos odómetros no inventa km ni costo por km", () => {
    const nave = { id: "v1", name: "Bus 244", internalNumber: "244" };
    expect(consumoPorNave([carga("AD895BJ", 40, 100_000, 120_000, nave)])[0]).toMatchObject({ km: null, costoPorKm: null });
  });

  it("un odómetro mal tipeado no infla los km del mes", () => {
    const nave = { id: "v1", name: "Bus 244", internalNumber: "244" };
    const [fila] = consumoPorNave([
      carga("AD895BJ", 40, 100_000, 248_000, nave, 2),
      carga("AD895BJ", 40, 100_000, 1, nave, 5),
      carga("AD895BJ", 40, 100_000, 248_200, nave, 9),
      carga("AD895BJ", 40, 100_000, 248_600, nave, 18)
    ]);
    expect(fila.km).toBe(600);
  });

  it("con una serie inconsistente no muestra km (y sí litros y plata)", () => {
    const nave = { id: "v1", name: "Bus 198", internalNumber: "198" };
    const [fila] = consumoPorNave([
      carga("AA724ZR", 40, 100_000, 2_000, nave, 2),
      carga("AA724ZR", 40, 100_000, 248_710, nave, 5),
      carga("AA724ZR", 40, 100_000, 10_000, nave, 18)
    ]);
    expect(fila).toMatchObject({ litros: 120, km: null, costoPorKm: null });
  });

  it("ordena de mayor a menor gasto", () => {
    const a = { id: "a", name: "A", internalNumber: null };
    const b = { id: "b", name: "B", internalNumber: null };
    expect(consumoPorNave([carga("AAA111", 10, 1_000, null, a), carga("BBB222", 10, 5_000, null, b)]).map((f) => f.nave)).toEqual(["B", "A"]);
  });
});

describe("consumoPorNave con el km de referencia de la nave", () => {
  it("no cuenta como km del mes tres km mal tipeados que crecen", () => {
    const carga = (km: number, dia: number) => ({ vehicleId: "n1", plate: "AA1", liters: 40, amountArs: 60_000, odometerKm: km, occurredAt: new Date(Date.UTC(2026, 10, dia, 13)) });
    const cargas = [carga(1, 2), carga(1000, 6), carga(2000, 10)];
    expect(consumoPorNave(cargas)[0].km).toBe(1999);
    expect(consumoPorNave(cargas, new Map([["n1", 158_000]]))[0].km).toBeNull();
  });
});
