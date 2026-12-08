import { describe, expect, it } from "vitest";
import { buildPaqueteSheets } from "./package";

const anulada = {
  occurredAt: new Date("2026-12-03T12:00:00Z"),
  category: "FUEL",
  vendor: "YPF",
  amountCents: 5500000,
  currency: "ARS",
  voidedAt: new Date("2026-12-04T09:30:00Z"),
  voidedReason: "Cargado dos veces",
  vehicle: { name: "Sprinter 1" },
  user: { name: "Admin Prueba", email: "admin@prueba.test" }
};

const adelanto = {
  occurredAt: new Date("2026-12-05T10:00:00Z"),
  amountCents: 3000000,
  currency: "ARS",
  method: "CASH",
  notes: "Para el viaje largo",
  settledAt: null,
  settledPeriod: null,
  voidedAt: null,
  voidedReason: null,
  appliedCents: 0,
  driver: { name: "Chofer Prueba", email: "chofer@prueba.test" }
};

describe("buildPaqueteSheets", () => {
  it("arma las dos hojas del paquete: anulados y adelantos", () => {
    const hojas = buildPaqueteSheets([anulada], [adelanto]);
    expect(hojas.map((hoja) => hoja.name)).toEqual(["Anulados", "Adelantos"]);
  });

  it("el anulado va con su motivo y sus datos, no desaparece", () => {
    const [anulados] = buildPaqueteSheets([anulada], []);
    const [fila] = anulados!.rows;
    expect(fila!.map((celda) => celda.v)).toEqual([
      new Date(Date.UTC(2026, 11, 3)), "Combustible", "YPF", "Sprinter 1", "Admin Prueba",
      55000, "ARS", new Date(Date.UTC(2026, 11, 4)), "Cargado dos veces"
    ]);
  });

  it("un anulado sin motivo se dice, no se deja vacío", () => {
    const [anulados] = buildPaqueteSheets([{ ...anulada, voidedReason: null }], []);
    expect(anulados!.rows[0]!.at(-1)!.v).toBe("Sin motivo registrado");
  });

  it("el adelanto marcado como anulado no se mezcla con el que está a descontar", () => {
    const [, adelantos] = buildPaqueteSheets([], [
      adelanto,
      { ...adelanto, voidedAt: new Date("2026-12-06T10:00:00Z"), voidedReason: "Se devolvió" },
      { ...adelanto, settledAt: new Date("2026-12-31T10:00:00Z"), settledPeriod: "2026-12" }
    ]);
    expect(adelantos!.rows.map((fila) => fila[5]!.v)).toEqual(["A descontar", "Anulado", "Descontado del sueldo"]);
  });

  it("sin nada anulado ni adelantos, las hojas salen vacías igual", () => {
    const hojas = buildPaqueteSheets([], []);
    expect(hojas.every((hoja) => hoja.rows.length === 0)).toBe(true);
    expect(hojas.every((hoja) => hoja.header !== null)).toBe(true);
  });
});
