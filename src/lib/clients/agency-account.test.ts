import { describe, expect, it } from "vitest";
import { accountTotals, checkCollections, historicalBalance, hundredths, movementAmounts } from "./agency-account";

const excursion = {
  kind: "AGENCY_SERVICE", totalCents: 10_000_00, currency: "ARS", commissionBps: 2000,
  collectedHereCents: 0, collectedThereCents: 0, pendingWithAgency: true,
  passengerCount: null, netUnitCents: null
};
const transfer = {
  ...excursion, kind: "AIRPORT_TRANSFER", totalCents: 30_000_00, commissionBps: 0,
  passengerCount: 2, netUnitCents: 12_000_00
};

describe("cuenta corriente por agencia", () => {
  it.each([
    [0, 30_000_00, 24_000_00], [30_000_00, 0, -6_000_00], [12_000_00, 18_000_00, 12_000_00],
    [0, 0, 24_000_00], [5_000_00, 0, 19_000_00]
  ])("conserva el neto por pasajero y el adicional de la agencia: cobros %s/%s", (here, there, expected) => {
    expect(movementAmounts({ ...transfer, collectedHereCents: here, collectedThereCents: there })).toEqual({
      balance: expected, commission: 0, pending: transfer.totalCents - here - there
    });
  });
  it("sin adicional la agencia remite exactamente el neto", () => {
    expect(movementAmounts({ ...transfer, totalCents: 24_000_00, collectedThereCents: 24_000_00 }).balance).toBe(24_000_00);
  });
  it("liquida el total desde el alta y asigna lo pendiente a quien va a cobrarlo", () => {
    expect(movementAmounts(excursion)).toEqual({ balance: 2_000_00, commission: 2_000_00, pending: 10_000_00 });
    expect(movementAmounts({ ...excursion, pendingWithAgency: false }).balance).toBe(-8_000_00);
    expect(movementAmounts({ ...excursion, collectedHereCents: 3_000_00, collectedThereCents: 5_000_00 }).balance).toBe(-1_000_00);
    expect(movementAmounts({ ...excursion, kind: "OUR_SERVICE", collectedHereCents: 10_000_00 }).balance).toBe(-2_000_00);
  });
  it("compensa pagos en ambos sentidos y mantiene las monedas separadas", () => {
    const totals = accountTotals([excursion, { ...excursion, kind: "RECEIVED_FROM_AGENCY", totalCents: 2_000_00 },
      { ...excursion, kind: "PAID_TO_AGENCY", totalCents: 300, currency: "USD" }]);
    expect(totals.get("ARS")).toEqual({ balance: 0, pending: 10_000_00 });
    expect(totals.get("USD")).toEqual({ balance: 300, pending: 0 });
  });
  it("valida centavos, porcentajes y cobros excesivos", () => {
    expect(hundredths("12,45", "comisión", 10000)).toBe(1245);
    for (const bad of ["1.555", "-1", "1e2", "", "100.01"]) expect(() => hundredths(bad, "comisión", 10000)).toThrow();
    expect(() => checkCollections(100, 60, 41)).toThrow();
    expect(movementAmounts({ ...excursion, totalCents: 101, commissionBps: 5000 }).commission).toBe(51);
  });
});

describe("saldo histórico de apertura", () => {
  it.each([
    ["CONFIRMED", 100, 95, 95],
    ["CONFIRMED", 100, null, 100],
    ["RECONCILED", 100, null, 100],
    ["PROVISIONAL", 100, 0, 0],
    ["PROVISIONAL", 100, null, null],
    ["REVIEW", 100, null, null],
    ["EMPTY", null, null, null]
  ] as const)("aplica %s con suma %s e importe acordado %s", (status, calculatedCents, agreedCents, expected) => {
    expect(historicalBalance({ status, calculatedCents, agreedCents })).toBe(expected);
  });
});
