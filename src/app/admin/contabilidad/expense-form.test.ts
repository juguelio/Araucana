import { describe, expect, it } from "vitest";
import { categoriaFijaDelEgreso } from "./expense-form";

describe("categoriaFijaDelEgreso", () => {
  it("deja elegir entre las categorías de egreso", () => {
    for (const categoria of ["REPAIR", "FUEL", "OTHER"]) {
      expect(categoriaFijaDelEgreso(categoria)).toBeNull();
    }
  });

  it("fija el pago de sueldo y el adelanto, que no se editan como egreso", () => {
    // Con el `<select>` de egresos, el navegador elegía la primera opción y el sueldo se guardaba
    // como «Arreglo»: dejaba de descontarse y se podía terminar pagando dos veces (#645).
    expect(categoriaFijaDelEgreso("DRIVER_SALARY")).toBe("DRIVER_SALARY");
    expect(categoriaFijaDelEgreso("SECRETARY_SALARY")).toBe("SECRETARY_SALARY");
    expect(categoriaFijaDelEgreso("DRIVER_ADVANCE")).toBe("DRIVER_ADVANCE");
  });

  it("un egreso nuevo no tiene categoría fija", () => {
    expect(categoriaFijaDelEgreso(undefined)).toBeNull();
  });
});
