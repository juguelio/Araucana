import { describe, expect, it } from "vitest";
import { patenteNormalizada, rendimientoPromedio, rendimientosDeCargas } from "./consumos";

const fecha = (iso: string) => new Date(iso);
const carga = (iso: string, liters: number, odometerKm: number | null, amountArs = 0) => ({ occurredAt: fecha(iso), liters, odometerKm, amountArs });

describe("consumos de combustible", () => {
  it("calcula el rendimiento entre cargas consecutivas con odómetro", () => {
    const tramos = rendimientosDeCargas([carga("2026-11-01T10:00:00Z", 40, 100000), carga("2026-11-05T10:00:00Z", 50, 100600)]);
    expect(tramos).toHaveLength(1);
    expect(tramos[0]).toMatchObject({ km: 600, liters: 50, kmPorLitro: 12 });
  });

  it("saltea las cargas sin odómetro en vez de inventar el tramo", () => {
    const tramos = rendimientosDeCargas([carga("2026-11-01T10:00:00Z", 40, 100000), carga("2026-11-03T10:00:00Z", 30, null), carga("2026-11-05T10:00:00Z", 50, 100600)]);
    expect(tramos).toHaveLength(1);
    expect(tramos[0].km).toBe(600);
  });

  it("un odómetro que baja es error de carga y no genera tramo", () => {
    expect(rendimientosDeCargas([carga("2026-11-01T10:00:00Z", 40, 100600), carga("2026-11-05T10:00:00Z", 50, 100000)])).toEqual([]);
  });

  it("el promedio pondera kilómetros sobre litros, no promedia promedios", () => {
    // Dos tramos bien distintos: 300 km con 30 L (10 km/L) y 600 km con 100 L (6 km/L).
    // El promedio simple daría 8; el ponderado es 900 km / 130 L = 6,92.
    const tramos = rendimientosDeCargas([
      carga("2026-11-01T10:00:00Z", 40, 1000),
      carga("2026-11-02T10:00:00Z", 30, 1300),
      carga("2026-11-03T10:00:00Z", 100, 1900)
    ]);
    expect(tramos.map((t) => t.kmPorLitro)).toEqual([10, 6]);
    expect(rendimientoPromedio(tramos)).toBe(6.92);
  });

  it("normaliza la patente del reporte para compararla con la ficha", () => {
    expect(patenteNormalizada("AA 724 ZR")).toBe("AA724ZR");
    expect(patenteNormalizada("ad-895-bj")).toBe("AD895BJ");
  });
});
