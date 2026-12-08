import { describe, expect, it } from "vitest";
import { centavosDePago } from "@/lib/accounting/sueldos";
import { centsToAmount, importeConCentavos } from "./salary-payment-form";

describe("centsToAmount", () => {
  it("manda el monto sugerido con coma decimal, como lo entiende el formulario", () => {
    expect(centsToAmount(79999_50)).toBe("79999,5");
    expect(centsToAmount(450_000_00)).toBe("450000");
    expect(centsToAmount(null)).toBe("");
  });
});

describe("importeConCentavos", () => {
  it("muestra dos decimales cuando hay centavos y ninguno cuando el importe es redondo", () => {
    // Antes salía «$ 39.999,5»: en una pantalla de sueldos parece un error de cuentas.
    expect(importeConCentavos(3_999_950, "ARS").replace(/\u00a0/g, " ")).toBe("$ 39.999,50");
    expect(importeConCentavos(7_000_000, "ARS").replace(/\u00a0/g, " ")).toBe("$ 70.000");
    expect(importeConCentavos(1_234_567, "ARS").replace(/\u00a0/g, " ")).toBe("$ 12.345,67");
    expect(importeConCentavos(5_050, "USD")).toContain("50,50");
  });
});

it("lee centavos con coma y rechaza un punto decimal ambiguo", () => {
  expect(centavosDePago("1.200,50")).toBe(120050);
  expect(centavosDePago("1.50")).toBeNull();
  expect(centavosDePago("0")).toBeNull();
});
