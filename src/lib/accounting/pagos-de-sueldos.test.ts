import { describe, expect, it } from "vitest";
import { abarcaMesesCompletos, avisoPeriodoSalarial, cajaDeSueldos, evaluarPeriodoSalarial, hojaPagosPorPeriodo } from "./pagos-de-sueldos";
import { createMonthPeriod, createRangePeriod } from "./period";
import type { AccountingExpenseRecord } from "./types";

const pago: AccountingExpenseRecord = {
  id: "p1", category: "DRIVER_SALARY", salaryPeriod: "2026-11",
  occurredAt: new Date("2026-12-05"), amountCents: 100015, currency: "ARS",
  vendor: null, method: null, notes: null, vehicle: null, user: null
};
const adelanto = { ...pago, id: "a", category: "DRIVER_ADVANCE", salaryPeriod: null, occurredAt: new Date("2026-11-20"), amountCents: 5025 };

describe("conciliación de sueldos", () => {
  it("lleva el pago de diciembre a la lectura salarial de noviembre junto al adelanto", () => {
    const filas = hojaPagosPorPeriodo([pago], [adelanto]).rows.map((r) => r.map((c) => c.v));
    expect(filas).toEqual([
      ["2026-11", adelanto.occurredAt, "Sin usuario", "Adelanto", 50.25, "ARS"],
      ["2026-11", pago.occurredAt, "Sin usuario", "Pago", 1000.15, "ARS"]
    ]);
    expect(cajaDeSueldos([adelanto])).toEqual([["ARS", { pagos: 0, adelantos: 5025 }]]);
    expect(cajaDeSueldos([pago, { ...pago, currency: "USD", amountCents: 175 }, { ...pago, category: "FUEL" }]))
      .toEqual([["ARS", { pagos: 100015, adelantos: 0 }], ["USD", { pagos: 175, adelantos: 0 }]]);
  });
  it("sólo agrega el detalle salarial para períodos completos, incluso entre años", () => {
    expect(abarcaMesesCompletos(createMonthPeriod("2026-11"))).toBe(true);
    expect(abarcaMesesCompletos(createRangePeriod("2026-12-01", "2027-01-31"))).toBe(true);
    expect(abarcaMesesCompletos(createRangePeriod("2026-11-02", "2026-11-30"))).toBe(false);
    expect(abarcaMesesCompletos(createRangePeriod("2026-11-01", "2026-11-29"))).toBe(false);
  });

  // #605: la condición miraba sólo `getUTCDate() === 1` y tenía dos puertas abiertas.
  describe("período con meses enteros (#605)", () => {
    const periodo = (from: string, to: string) => ({ from: new Date(from), to: new Date(to), label: "" });

    it("los constructores reales del producto dan períodos completos", () => {
      // Mes suelto, varios meses, y el rango que arma la pantalla con fin inclusivo.
      expect(evaluarPeriodoSalarial(createMonthPeriod("2026-11"))).toEqual({ completo: true });
      expect(evaluarPeriodoSalarial(createRangePeriod("2026-11-01", "2027-02-28"))).toEqual({ completo: true });
      expect(abarcaMesesCompletos(createRangePeriod("2026-11-01", "2026-11-30"))).toBe(true);
    });

    it("rechaza un período que empieza el día 1 pero no a la medianoche", () => {
      // Antes pasaba: la hoja se generaba con medio día de menos.
      const evaluacion = evaluarPeriodoSalarial(periodo("2026-11-01T12:00:00.000Z", "2026-12-01T00:00:00.000Z"));
      expect(evaluacion.completo).toBe(false);
      expect(evaluacion.completo === false && evaluacion.motivo).toContain("empieza el 01/11/2026");
      expect(abarcaMesesCompletos(periodo("2026-11-01T03:00:00.000Z", "2026-12-01T00:00:00.000Z"))).toBe(false);
    });

    it("un fin de mes inclusivo ya no apaga la hoja en silencio", () => {
      // Último día del mes: `getUTCDate()` daba 30, la condición era false y el Excel salía sin sueldos, sin aviso.
      const evaluacion = evaluarPeriodoSalarial(periodo("2026-11-01T00:00:00.000Z", "2026-11-30T03:00:00.000Z"));
      expect(evaluacion.completo).toBe(false);
      expect(evaluacion.completo === false && evaluacion.motivo).toContain("fin de mes inclusivo");
      expect(evaluacion.completo === false && evaluacion.motivo).toContain("01/12/2026");
      // Y el paquete trae la hoja de aviso con ese motivo, no un Excel más corto y mudo.
      const aviso = avisoPeriodoSalarial(periodo("2026-11-01T00:00:00.000Z", "2026-11-30T03:00:00.000Z"));
      expect(aviso?.name).toBe("Sueldos (aviso)");
      expect(aviso?.rows[0][0].v).toContain("fin de mes inclusivo");
    });

    it("no confunde un rango corto con meses enteros ni deja pasar un período vacío", () => {
      expect(evaluarPeriodoSalarial(periodo("2026-11-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z")).completo).toBe(false);
      expect(evaluarPeriodoSalarial(periodo("2026-12-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z")).completo).toBe(false);
      expect(evaluarPeriodoSalarial(periodo("no-es-fecha", "2026-12-01T00:00:00.000Z")).completo).toBe(false);
      // Con meses enteros no hay hoja de aviso: la que va es la de pagos.
      expect(avisoPeriodoSalarial(createMonthPeriod("2026-11"))).toBeNull();
    });
  });
});
