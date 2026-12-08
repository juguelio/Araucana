import { describe, expect, it } from "vitest";
import { abarcaMesesCompletos, cajaDeSueldos, hojaPagosPorPeriodo } from "./pagos-de-sueldos";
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
});
