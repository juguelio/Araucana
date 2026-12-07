import { describe, expect, it } from "vitest";
import { buildIvaSheet } from "./iva";
import { esAlícuotaValida, ivaDeImporte, netoDeImporte } from "./iva-tasas";
import type { AccountingExpenseRecord } from "./types";

const egreso = (over: Partial<AccountingExpenseRecord> & { amountCents: number }): AccountingExpenseRecord => ({
  id: "e1",
  category: "REPAIR",
  currency: "ARS",
  occurredAt: new Date("2026-12-05T12:00:00Z"),
  salaryPeriod: null,
  vendor: "Taller Elordi",
  method: "TRANSFER",
  notes: null,
  vehicle: null,
  user: null,
  ...over
} as AccountingExpenseRecord);

describe("IVA informativo", () => {
  it("saca el IVA de adentro del importe, no lo suma arriba", () => {
    // 121.000 con IVA 21% → 100.000 neto + 21.000 de IVA.
    expect(ivaDeImporte(12_100_000, "21")).toBe(2_100_000);
    expect(netoDeImporte(12_100_000, "21")).toBe(10_000_000);
  });

  it("10,5% y 27%", () => {
    expect(ivaDeImporte(11_050_000, "10.5")).toBe(1_050_000);
    expect(ivaDeImporte(12_700_000, "27")).toBe(2_700_000);
  });

  it("sin alícuota no hay IVA", () => {
    expect(ivaDeImporte(12_100_000, "0")).toBe(0);
    expect(ivaDeImporte(12_100_000, "")).toBe(0);
    expect(ivaDeImporte(12_100_000, "cualquier cosa")).toBe(0);
  });

  it("redondea al centavo para que la suma cierre", () => {
    const iva = ivaDeImporte(1000, "21");
    expect(Number.isInteger(iva)).toBe(true);
    expect(iva).toBe(174);
  });

  it("sólo acepta las alícuotas que se usan", () => {
    expect(esAlícuotaValida("21")).toBe(true);
    expect(esAlícuotaValida("10.5")).toBe(true);
    expect(esAlícuotaValida("27")).toBe(true);
    expect(esAlícuotaValida("19")).toBe(false);
  });

  it("la hoja del Excel lista sólo lo que tiene IVA y aclara que no suma", () => {
    const sheet = buildIvaSheet([
      egreso({ id: "e1", amountCents: 12_100_000, ivaRate: "21", ivaCents: 2_100_000 }),
      egreso({ id: "e2", amountCents: 5_000_000, ivaRate: null, ivaCents: null }),
      egreso({ id: "e3", amountCents: 11_050_000, ivaRate: "10.5", ivaCents: 1_050_000 })
    ]);

    expect(sheet.name).toBe("IVA (informativo)");
    expect(sheet.header).toContain("IVA incluido");
    // encabezado + 2 filas con IVA + total por moneda + nota
    // Las celdas de plata van en pesos (centavos / 100): el neto de e1 es 121.000 − 21.000 = 100.000.
    const textos = JSON.stringify(sheet.rows);
    expect(textos).toContain('"v":100000'); // neto de e1
    expect(textos).toContain('"v":21000'); // su IVA
    expect(textos).not.toContain('"v":50000'); // el egreso sin IVA no aparece
    expect(textos).toContain("No reemplaza la presentación de IVA");
  });

  it("sin egresos con IVA, la hoja lo dice en vez de quedar vacía", () => {
    const sheet = buildIvaSheet([egreso({ amountCents: 1000 })]);
    expect(sheet.rows[0][0].v).toMatch(/No hay egresos con IVA/);
  });
});
