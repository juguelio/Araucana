import { describe, expect, it } from "vitest";
import {
  buildAccountingReport,
  createMonthPeriod,
  createRangePeriod,
  parseAccountingEntryInput,
  reservationToIncome
} from "./service";
import type { AccountingExpenseRecord, AccountingReservationRecord } from "./types";

const vehicle = { id: "veh-1", name: "Araucana 24" };
const route = { from: "San Martin", to: "Bariloche" };
const schedule = { id: "sched-1", vehicle, route };

function reservation(overrides: Partial<AccountingReservationRecord>): AccountingReservationRecord {
  return {
    id: "res-1",
    code: "ARC-1",
    status: "PENDING_PAYMENT",
    totalCents: 100_000,
    currency: "ARS",
    createdAt: new Date("2026-05-03T12:00:00.000Z"),
    payment: null,
    schedule,
    ...overrides
  };
}

function expense(overrides: Partial<AccountingExpenseRecord>): AccountingExpenseRecord {
  return {
    id: "entry-1",
    category: "FUEL",
    amountCents: 50_000,
    currency: "ARS",
    occurredAt: new Date("2026-05-04T12:00:00.000Z"),
    salaryPeriod: null,
    vendor: null,
    method: null,
    notes: null,
    vehicle,
    user: null,
    ...overrides
  };
}

describe("accounting service", () => {
  it("creates an inclusive month period", () => {
    const period = createMonthPeriod("2026-05");

    expect(period.from.toISOString()).toBe("2026-05-01T00:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(period.label).toBe("Mayo 2026");
  });

  it("creates an inclusive custom range period", () => {
    const period = createRangePeriod("2026-05-10", "2026-05-12");

    expect(period.from.toISOString()).toBe("2026-05-10T00:00:00.000Z");
    expect(period.to.toISOString()).toBe("2026-05-13T00:00:00.000Z");
  });

  it("turns approved payments into automatic income", () => {
    const income = reservationToIncome(reservation({
      payment: {
        status: "APPROVED",
        amountCents: 75_125, currency: "USD",
        updatedAt: new Date("2026-06-01T12:00:00Z"),
        approvedAt: new Date("2026-05-05T09:00:00.000Z")
      }
    }));

    expect(income).toMatchObject({
      id: "res-1",
      source: "reservation",
      amountCents: 75_125,
      currency: "USD",
      vehicleId: "veh-1",
      vehicleName: "Araucana 24",
      description: "ARC-1 · San Martin a Bariloche"
    });
    expect(income?.occurredAt.toISOString()).toBe("2026-05-05T09:00:00.000Z");
  });

  it("turns confirmed reservations without approved payments into automatic income", () => {
    const income = reservationToIncome(reservation({ status: "CONFIRMED" }));

    expect(income?.occurredAt.toISOString()).toBe("2026-05-03T12:00:00.000Z");
  });

  it("conserva en Caja un cobro en dólares aunque se corrija el precio de la reserva a cero", () => {
    const income = reservationToIncome(reservation({ totalCents: 0,
      payment: { status: "APPROVED", amountCents: 1000, currency: "USD",
        updatedAt: new Date("2026-05-03T12:00:00Z"), approvedAt: new Date("2026-05-03T12:00:00Z") }
    }));
    expect(income).toMatchObject({ amountCents: 1000, currency: "USD", paymentStatus: "APPROVED" });
    expect(reservationToIncome(reservation({ status: "CONFIRMED", totalCents: 0 }))).toBeNull();
  });

  it("excludes pending or cancelled reservations without approved payments", () => {
    expect(reservationToIncome(reservation({ status: "PENDING_PAYMENT" }))).toBeNull();
    expect(reservationToIncome(reservation({ status: "CANCELLED" }))).toBeNull();
  });

  it("builds totals and report groups", () => {
    const report = buildAccountingReport({
      reservations: [
        reservation({
          id: "res-1",
          totalCents: 120_000,
          payment: { status: "APPROVED", amountCents: 120_000, currency: "ARS", updatedAt: new Date("2026-06-01T12:00:00Z"), approvedAt: new Date("2026-05-03T12:00:00.000Z") }
        }),
        reservation({
          id: "res-2",
          status: "PENDING_PAYMENT",
          totalCents: 80_000
        })
      ],
      expenses: [
        expense({ id: "fuel", category: "FUEL", amountCents: 40_000 }),
        expense({
          id: "salary",
          category: "DRIVER_SALARY",
          amountCents: 70_000,
          vehicle: null,
          user: { id: "user-1", name: "Chofer", email: "chofer@araucana.com", role: "DRIVER" }
        })
      ]
    });

    expect(report.totals).toEqual({
      incomeCents: 120_000,
      expenseCents: 110_000,
      balanceCents: 10_000
    });
    expect(report.incomeByVehicle).toEqual([
      { id: "veh-1", label: "Araucana 24", amountCents: 120_000, currency: "ARS" }
    ]);
    expect(report.expensesByVehicle).toEqual([
      { id: "veh-1", label: "Araucana 24", amountCents: 40_000, currency: "ARS" }
    ]);
    expect(report.expensesByCategory).toEqual([
      { id: "DRIVER_SALARY", label: "Sueldo chofer", amountCents: 70_000, currency: "ARS" },
      { id: "FUEL", label: "Combustible", amountCents: 40_000, currency: "ARS" }
    ]);
    expect(report.salariesByPerson).toEqual([
      { id: "user-1", label: "Chofer", amountCents: 70_000, currency: "ARS" }
    ]);
  });

  it("no suma monedas distintas dentro de un mismo grupo", () => {
    const report = buildAccountingReport({
      reservations: [],
      expenses: [
        expense({ id: "entry-ars", category: "FUEL", amountCents: 50_000, currency: "ARS" }),
        expense({ id: "entry-usd", category: "FUEL", amountCents: 30_000, currency: "USD" })
      ]
    });

    expect(report.expensesByCategory).toEqual([
      { id: "FUEL", label: "Combustible", amountCents: 50_000, currency: "ARS" },
      { id: "FUEL", label: "Combustible", amountCents: 30_000, currency: "USD" }
    ]);
    expect(report.expensesByVehicle).toEqual([
      { id: "veh-1", label: "Araucana 24", amountCents: 50_000, currency: "ARS" },
      { id: "veh-1", label: "Araucana 24", amountCents: 30_000, currency: "USD" }
    ]);
  });

  it("validates salary payments with user and monthly period", () => {
    const parsed = parseAccountingEntryInput({
      category: "DRIVER_SALARY",
      amount: "125000",
      occurredAt: "2026-05-10",
      userId: "user-1",
      salaryPeriod: "2026-05"
    });

    expect(parsed).toMatchObject({
      category: "DRIVER_SALARY",
      amountCents: 12_500_000,
      userId: "user-1",
      salaryPeriod: "2026-05"
    });
  });

  it("guarda a quién se le pagó y con qué medio", () => {
    const parsed = parseAccountingEntryInput({
      category: "REPAIR",
      amount: "450000",
      occurredAt: "2026-12-03",
      vendor: "  Taller Pérez  ",
      method: "TRANSFER"
    });

    expect(parsed).toMatchObject({ vendor: "Taller Pérez", method: "TRANSFER" });
  });

  it("no acepta un medio de pago que no existe y recorta el proveedor a 120 caracteres", () => {
    expect(() => parseAccountingEntryInput({
      category: "TOLL",
      amount: "1500",
      occurredAt: "2026-12-03",
      method: "CHEQUE"
    })).toThrow("Elegí con qué se pagó: efectivo, transferencia, tarjeta u otro.");

    const parsed = parseAccountingEntryInput({
      category: "TOLL",
      amount: "1500",
      occurredAt: "2026-12-03",
      vendor: "x".repeat(200)
    });

    expect(parsed.vendor).toHaveLength(120);
    // Sin medio el egreso se guarda igual: los que carga la ficha de la nave antes de esta etapa no lo tienen.
    expect(parsed.method).toBeUndefined();
  });

  it("rejects invalid accounting entries", () => {
    expect(() => parseAccountingEntryInput({
      category: "DRIVER_SALARY",
      amount: "0",
      occurredAt: "",
      userId: "",
      salaryPeriod: ""
    })).toThrow("Ingresa un monto mayor a cero.");

    expect(() => parseAccountingEntryInput({
      category: "FUEL",
      amount: "10000",
      occurredAt: "not-a-date"
    })).toThrow("Ingresa una fecha valida.");
  });
});

describe("egresos anulados", () => {
  it("un egreso anulado no suma ni aparece en el informe, aunque venga en la lista", () => {
    const report = buildAccountingReport({
      reservations: [],
      expenses: [
        expense({ id: "vigente", amountCents: 40_000 }),
        expense({ id: "anulado", amountCents: 99_000, voidedAt: new Date("2026-05-05T10:00:00.000Z"), voidedReason: "cargado dos veces" })
      ]
    });

    expect(report.expenses.map((entry) => entry.id)).toEqual(["vigente"]);
    expect(report.totals.expenseCents).toBe(40_000);
    expect(report.expensesByCategory).toEqual([
      { id: "FUEL", label: "Combustible", amountCents: 40_000, currency: "ARS" }
    ]);
  });

  it("si el mes tiene sólo anulados, el total queda en cero", () => {
    const report = buildAccountingReport({
      reservations: [],
      expenses: [expense({ id: "anulado", voidedAt: new Date("2026-05-05T10:00:00.000Z") })]
    });

    expect(report.expenses).toEqual([]);
    expect(report.totals.expenseCents).toBe(0);
  });
});

describe("el mes del cliente en hora argentina (8-dic)", () => {
  const noviembre = createMonthPeriod("2026-11");
  const diciembre = createMonthPeriod("2026-12");
  const pagoDeNoche = reservation({
    status: "CONFIRMED",
    payment: {
      status: "APPROVED", amountCents: 45_000, currency: "ARS",
      // 30/11 a las 23:30 en San Martín de los Andes: en UTC ya es el 1/12.
      approvedAt: new Date("2026-12-01T02:30:00.000Z"), updatedAt: new Date("2026-12-01T02:30:00.000Z")
    }
  });

  it("un pago aprobado el 30/11 a las 23:30 suma en noviembre, no en diciembre", () => {
    const enNoviembre = buildAccountingReport({ reservations: [pagoDeNoche], expenses: [], period: noviembre });
    const enDiciembre = buildAccountingReport({ reservations: [pagoDeNoche], expenses: [], period: diciembre });

    expect(enNoviembre.incomes.map((i) => i.amountCents)).toEqual([45_000]);
    expect(enDiciembre.incomes).toEqual([]);
  });

  it("un pago aprobado el 1/12 a las 00:30 (hora argentina) es de diciembre", () => {
    const madrugada = reservation({
      status: "CONFIRMED",
      payment: {
        status: "APPROVED", amountCents: 30_000, currency: "ARS",
        approvedAt: new Date("2026-12-01T03:30:00.000Z"), updatedAt: new Date("2026-12-01T03:30:00.000Z")
      }
    });

    expect(buildAccountingReport({ reservations: [madrugada], expenses: [], period: noviembre }).incomes).toEqual([]);
    expect(buildAccountingReport({ reservations: [madrugada], expenses: [], period: diciembre }).incomes).toHaveLength(1);
  });

  it("una reserva confirmada sin pago, creada el 31/10 a las 22:00, es de octubre", () => {
    const tarde = reservation({ status: "CONFIRMED", createdAt: new Date("2026-11-01T01:00:00.000Z") });

    expect(buildAccountingReport({ reservations: [tarde], expenses: [], period: createMonthPeriod("2026-10") }).incomes).toHaveLength(1);
    expect(buildAccountingReport({ reservations: [tarde], expenses: [], period: noviembre }).incomes).toEqual([]);
  });

  it("los egresos siguen yendo por su fecha: el del 1/12 no se corre a noviembre", () => {
    const egreso = expense({ category: "REPAIR", occurredAt: new Date("2026-12-01T00:00:00.000Z") });

    expect(buildAccountingReport({ reservations: [], expenses: [egreso], period: noviembre }).expenses).toEqual([]);
    expect(buildAccountingReport({ reservations: [], expenses: [egreso], period: diciembre }).expenses).toHaveLength(1);
  });
});
