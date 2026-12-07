import { describe, expect, it } from "vitest";
import { MEDIOS_DE_PAGO, esMedioDePago, normalizarMedioDePago } from "./payment-methods";

describe("medios de pago", () => {
  it("acepta tarjeta, que es lo que faltaba para cargar desde la oficina", () => {
    for (const escrito of ["Tarjeta", "tarjeta", "TARJETA", "tj", " TJ "]) {
      expect(normalizarMedioDePago(escrito)).toBe("Tarjeta");
    }
  });

  it("los tres medios que se pueden cobrar hoy en la orden de servicio", () => {
    expect(MEDIOS_DE_PAGO.map((medio) => medio.nombre)).toEqual(["Efectivo", "Transferencia", "Tarjeta"]);
    expect(MEDIOS_DE_PAGO.map((medio) => medio.abreviatura)).toEqual(["EF", "TR", "TJ"]);
  });

  it("lo que no reconoce lo devuelve nulo, sin inventar un medio", () => {
    expect(normalizarMedioDePago("")).toBeNull();
    expect(normalizarMedioDePago("cheque")).toBeNull();
    expect(esMedioDePago("cheque")).toBe(false);
    expect(esMedioDePago("Tarjeta")).toBe(true);
  });
});
