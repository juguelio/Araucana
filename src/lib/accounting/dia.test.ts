import { describe, expect, it } from "vitest";
import {
  diaVecino,
  esFechaDeCalendario,
  etiquetaDelDia,
  fechaDeEgreso,
  fechaDeIngreso,
  fechaDeLaUrl,
  movimientosDelDia,
  periodoDeConsulta,
  periodoDelDia
} from "./dia";
import type { AccountingExpenseRecord, AccountingIncomeItem } from "./types";

const vehicle = { id: "veh-1", name: "Araucana 24" };

function ingreso(overrides: Partial<AccountingIncomeItem>): AccountingIncomeItem {
  return {
    id: "ing-1",
    source: "reservation",
    code: "ARC-1",
    description: "ARC-1 · San Martín a Bariloche",
    amountCents: 100_000,
    currency: "ARS",
    occurredAt: new Date("2026-12-06T12:00:00.000Z"),
    vehicleId: "veh-1",
    vehicleName: "Araucana 24",
    driverId: null,
    driverName: null,
    routeLabel: "San Martín a Bariloche",
    routeFrom: "San Martín",
    routeTo: "Bariloche",
    status: "CONFIRMED",
    paymentStatus: "APPROVED",
    ...overrides
  } as AccountingIncomeItem;
}

function egreso(overrides: Partial<AccountingExpenseRecord>): AccountingExpenseRecord {
  return {
    id: "entry-1",
    category: "REPAIR",
    amountCents: 40_000,
    currency: "ARS",
    occurredAt: new Date("2026-12-06T00:00:00.000Z"),
    salaryPeriod: null,
    vendor: "Taller Pérez",
    method: "TRANSFER",
    notes: null,
    vehicle,
    source: "manual",
    ...overrides
  } as AccountingExpenseRecord;
}

describe("vista diaria de Contabilidad", () => {
  it("sólo acepta fechas reales del calendario", () => {
    expect(esFechaDeCalendario("2026-12-06")).toBe(true);
    expect(esFechaDeCalendario("2026-02-31")).toBe(false);
    expect(esFechaDeCalendario("6/12/2026")).toBe(false);
    expect(esFechaDeCalendario(undefined)).toBe(false);
  });

  it("si la fecha de la URL no sirve, muestra hoy", () => {
    expect(fechaDeLaUrl("2026-12-06", "2026-12-06")).toBe("2026-12-06");
    expect(fechaDeLaUrl("cualquier-cosa", "2026-12-06")).toBe("2026-12-06");
    expect(fechaDeLaUrl("2026-13-01", "2026-12-06")).toBe("2026-12-06");
  });

  it("un cobro de las 22:30 del 6 es del 6 aunque en UTC sea el 7", () => {
    // 6/12 22:30 ART = 7/12 01:30 UTC
    const cobro = ingreso({ occurredAt: new Date("2026-12-07T01:30:00.000Z") });
    expect(fechaDeIngreso(cobro)).toBe("2026-12-06");
  });

  it("un cobro de las 21:30 del 5 no se cuela en el 6", () => {
    // 5/12 21:30 ART = 6/12 00:30 UTC
    const cobro = ingreso({ occurredAt: new Date("2026-12-06T00:30:00.000Z") });
    expect(fechaDeIngreso(cobro)).toBe("2026-12-05");
  });

  it("el cobro de un viaje especial ya viene con fecha, así que no se le resta el huso", () => {
    // Se guarda 00:00 UTC del día elegido: restarle el huso lo mandaría al día anterior.
    const cobro = ingreso({ source: "special-trip", occurredAt: new Date("2026-12-06T00:00:00.000Z") });
    expect(fechaDeIngreso(cobro)).toBe("2026-12-06");
  });

  it("un egreso cargado para el 6 cae en el 6 y no en el 5", () => {
    expect(fechaDeEgreso(egreso({ occurredAt: new Date("2026-12-06T00:00:00.000Z") }))).toBe("2026-12-06");
  });

  it("la carga de YPF de las 22:30 del 6, ya normalizada, cae en el 6", () => {
    // `cargasAEgresos` la pasa a 00:00 UTC del día argentino antes de sumarla.
    expect(fechaDeEgreso(egreso({ source: "ypf", occurredAt: new Date("2026-12-06T00:00:00.000Z") }))).toBe("2026-12-06");
  });

  it("el informe del día deja sólo los movimientos de ese día y vuelve a sumar", () => {
    const report = movimientosDelDia({
      incomes: [
        ingreso({ id: "a", amountCents: 100_000, occurredAt: new Date("2026-12-07T01:30:00.000Z") }),
        ingreso({ id: "b", amountCents: 90_000, occurredAt: new Date("2026-12-05T15:00:00.000Z") })
      ],
      expenses: [
        egreso({ id: "c", amountCents: 40_000, occurredAt: new Date("2026-12-06T00:00:00.000Z") }),
        egreso({ id: "d", amountCents: 10_000, occurredAt: new Date("2026-12-05T00:00:00.000Z") })
      ]
    }, "2026-12-06");

    expect(report.incomes.map((i) => i.id)).toEqual(["a"]);
    expect(report.expenses.map((e) => e.id)).toEqual(["c"]);
    expect(report.totals).toEqual({ incomeCents: 100_000, expenseCents: 40_000, balanceCents: 60_000 });
    expect(report.expensesByCategory).toEqual([{ id: "REPAIR", label: "Arreglo", amountCents: 40_000, currency: "ARS" }]);
  });

  it("el día vacío da cero y no rompe", () => {
    const report = movimientosDelDia({ incomes: [], expenses: [] }, "2026-12-06");
    expect(report.totals).toEqual({ incomeCents: 0, expenseCents: 0, balanceCents: 0 });
    expect(report.incomes).toEqual([]);
    expect(report.expensesByCategory).toEqual([]);
  });

  it("el período de consulta cubre el día entero con holgura a los costados", () => {
    const { from, to } = periodoDeConsulta("2026-12-06");
    expect(from.toISOString()).toBe("2026-12-05T00:00:00.000Z");
    expect(to.toISOString()).toBe("2026-12-08T00:00:00.000Z");
    const dia = periodoDelDia("2026-12-06");
    expect(dia.from.toISOString()).toBe("2026-12-06T00:00:00.000Z");
    expect(dia.to.toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });

  it("va de un día al otro cruzando mes y año", () => {
    expect(diaVecino("2026-12-31", 1)).toBe("2027-01-01");
    expect(diaVecino("2027-01-01", -1)).toBe("2026-12-31");
    expect(diaVecino("2026-03-01", -1)).toBe("2026-02-28");
    expect(diaVecino("2026-12-06", 0)).toBe("2026-12-06");
  });

  it("nombra el día en castellano", () => {
    expect(etiquetaDelDia("2026-12-06")).toBe("domingo, 6 de diciembre");
  });
});
