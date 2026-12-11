import { describe, expect, it } from "vitest";
import { minimosPorMoneda, precio } from "./tarifas";

describe("tarifas de la portada", () => {
  it("muestra el mínimo disponible de cada moneda con sus centavos", () => {
    const minimos = minimosPorMoneda([
      { priceCents: 3200, currency: "USD" },
      { priceCents: 1800050, currency: "ARS" },
      { priceCents: 2000000, currency: "ARS" }
    ], "es");
    expect(minimos).toBe([precio(1800050, "ARS", "es"), precio(3200, "USD", "es")].join(" o "));
    expect(minimos).toMatch(/18\.000,50/);
  });

  it("sin tarifas no publica un importe", () => {
    expect(minimosPorMoneda([], "pt")).toBe("");
  });
});
