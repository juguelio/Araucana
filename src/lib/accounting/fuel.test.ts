import { describe, expect, it } from "vitest";
import { cargasAEgresos, diaCalendarioArgentino, instantesEnHusoArgentino, mesDelReporteYpf, notaDeCarga, reporteDeOtroMes, type CargaDeCombustible } from "./fuel";
import { buildAccountingReport, createMonthPeriod } from "./service";

const nave = { id: "veh-1", name: "Araucana 24" };

function carga(overrides: Partial<CargaDeCombustible> = {}): CargaDeCombustible {
  return {
    id: "carga-1",
    vehicleId: nave.id,
    plate: "AB873FL",
    occurredAt: new Date("2026-11-28T12:00:00.000Z"),
    station: "01924 - LA VEGA S.A.",
    // Prisma devuelve Decimal: el mapeo tiene que aceptar el `toString()`.
    liters: { toString: () => "67.7" },
    amountArs: { toString: () => "190056.88" },
    driverName: "NADER, PABLO AGUSTIN MARIANO",
    vehicle: nave,
    ...overrides
  };
}

describe("combustible como egreso", () => {
  it("convierte cada carga en un egreso de combustible en pesos", () => {
    const [egreso] = cargasAEgresos([carga()]);

    expect(egreso.id).toBe("ypf:carga-1");
    expect(egreso.category).toBe("FUEL");
    expect(egreso.currency).toBe("ARS");
    expect(egreso.amountCents).toBe(19_005_688);
    expect(egreso.occurredAt.toISOString()).toBe("2026-11-28T00:00:00.000Z");
    expect(egreso.vehicle).toEqual(nave);
    expect(egreso.user).toBeNull();
    expect(egreso.source).toBe("ypf");
    expect(egreso.plate).toBe("AB873FL");
  });

  it("una carga sin unidad conserva la patente y no inventa nave", () => {
    const [egreso] = cargasAEgresos([carga({ vehicleId: null, vehicle: null, plate: "34374998" })]);

    expect(egreso.vehicle).toBeNull();
    expect(egreso.plate).toBe("34374998");
  });

  it("la nota dice estación, litros, patente y chofer", () => {
    expect(notaDeCarga(carga())).toBe(
      "01924 - LA VEGA S.A. · 67,7 L · AB873FL · chofer NADER, PABLO AGUSTIN MARIANO"
    );
  });

  it("sin estación ni chofer la nota no queda con separadores sueltos", () => {
    expect(notaDeCarga(carga({ station: null, driverName: null }))).toBe("Patente AB873FL · 67,7 L · AB873FL");
  });

  it("entra en los totales y en la categoría Combustible del informe contable", () => {
    const period = createMonthPeriod("2026-11");
    const report = buildAccountingReport({
      reservations: [],
      expenses: cargasAEgresos([carga(), carga({ id: "carga-2", amountArs: { toString: () => "1000000.00" } })]),
      period
    });

    expect(report.expenses).toHaveLength(2);
    expect(report.totals.expenseCents).toBe(19_005_688 + 100_000_000);
    expect(report.totals.balanceCents).toBe(-(19_005_688 + 100_000_000));
    expect(report.expensesByCategory).toEqual([
      { id: "FUEL", label: "Combustible", amountCents: 19_005_688 + 100_000_000, currency: "ARS" }
    ]);
  });

  it("una carga fuera del período no entra", () => {
    const report = buildAccountingReport({
      reservations: [],
      expenses: cargasAEgresos([carga({ occurredAt: new Date("2026-12-02T12:00:00.000Z") })]),
      period: createMonthPeriod("2026-11")
    });

    expect(report.expenses).toHaveLength(0);
    expect(report.totals.expenseCents).toBe(0);
  });

  it("la carga de las 22:30 del 30/11 queda en noviembre y con fecha 30/11", () => {
    // 30/11 22:30 en Argentina es 01/12 01:30 UTC: sin normalizar, el panel mostraba 01/12 y la
    // mandaba al mes siguiente.
    const cargaDeLaNoche = carga({ occurredAt: new Date("2026-12-01T01:30:00.000Z") });

    expect(diaCalendarioArgentino(cargaDeLaNoche.occurredAt).toISOString()).toBe("2026-11-30T00:00:00.000Z");

    const report = buildAccountingReport({
      reservations: [],
      expenses: cargasAEgresos([cargaDeLaNoche]),
      period: createMonthPeriod("2026-11")
    });
    expect(report.expenses).toHaveLength(1);
    expect(report.totals.expenseCents).toBe(19_005_688);
  });

  it("el rango de consulta del mes va en hora argentina", () => {
    const { desde, hasta } = instantesEnHusoArgentino(createMonthPeriod("2026-11"));

    expect(desde.toISOString()).toBe("2026-11-01T03:00:00.000Z");
    expect(hasta.toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });

  it("después de importar YPF se abre el mes del reporte, no el que se estaba mirando", () => {
    // El reporte de noviembre trae la carga del 30 a las 22:30 (ya es 1/12 en UTC): sigue siendo noviembre.
    const filas = [
      { occurredAt: new Date("2026-11-05T12:00:00.000Z") },
      { occurredAt: new Date("2026-12-01T01:30:00.000Z") }
    ];

    expect(mesDelReporteYpf(filas)).toBe("2026-11");
    expect(mesDelReporteYpf([])).toBeNull();
  });
});

describe("el reporte que se muestra no es del mes que se mira", () => {
  it("avisa cuando el último reporte es de otro mes", () => {
    // Diciembre vacío, noviembre con 156 cargas: la pantalla cae al reporte de noviembre y tiene que
    // decirlo, porque esos millones no son egresos de diciembre.
    expect(reporteDeOtroMes("2026-11", "2026-12")).toBe(true);
  });

  it("no avisa cuando el reporte es del mes que se mira", () => {
    expect(reporteDeOtroMes("2026-11", "2026-11")).toBe(false);
  });

  it("no avisa si todavía no hay ningún reporte", () => {
    expect(reporteDeOtroMes(null, "2026-12")).toBe(false);
  });
});
