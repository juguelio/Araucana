import { describe, expect, it } from "vitest";
import { ingresoDeCobro } from "./cobros-de-viajes";
import { buildAccountingReport, createMonthPeriod } from "./service";
import { totalsByCurrency } from "./export-rows";

const base = {
  tripId: "trip", client: "Agencia", currency: "ARS", destination: "Neuquén", status: "CONFIRMED",
  vehicleId: null, vehicleName: null, driverId: null, driverName: null, indice: 1,
  pago: { date: "2026-11-30", amount: "250,75", kind: "DEPOSIT", method: "Transferencia" }
};

describe("cobros de viajes especiales en Contabilidad", () => {
  it("imputa cada seña por la fecha de cobro, conserva centavos y separa las monedas", () => {
    const noviembre = ingresoDeCobro(base)!;
    const diciembre = ingresoDeCobro({ ...base, indice: 2, pago: { date: "2026-12-01", amount: "100" } })!;
    const dolares = ingresoDeCobro({ ...base, currency: "USD", tripId: "otro" })!;
    const report = buildAccountingReport({ period: createMonthPeriod("2026-11"), reservations: [], expenses: [], tripPayments: [noviembre, diciembre, dolares] });
    expect(report.incomes).toHaveLength(2);
    expect(totalsByCurrency(report).map((t) => [t.currency, t.incomeCents])).toEqual([["ARS", 25075], ["USD", 25075]]);
    expect(noviembre.description).toContain("Transferencia");
  });
  it("un cobro válido sigue en el mes después de cancelar el viaje; los movimientos sin fecha o importe válido requieren revisión", () => {
    expect(ingresoDeCobro({ ...base, status: "CANCELLED" })?.amountCents).toBe(25075);
    expect(ingresoDeCobro({ ...base, pago: { date: "", amount: "1" } })).toBeNull();
    expect(ingresoDeCobro({ ...base, pago: { date: "2026-02-30", amount: "1" } })).toBeNull();
    expect(ingresoDeCobro({ ...base, pago: { date: "2026-11-30", amount: "x" } })).toBeNull();
  });
});
