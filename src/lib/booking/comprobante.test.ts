import { describe, expect, it } from "vitest";
import { comprobanteDe, comprobanteMessage, comprobantePath, comprobanteTitle } from "./comprobante";

describe("comprobante de la reserva", () => {
  it("usa boleto para el servicio público y voucher para el resto", () => {
    expect(comprobanteDe("SEATED")).toBe("boleto");
    expect(comprobanteDe("AIRPORT")).toBe("voucher");
    expect(comprobanteDe("CHAPELCO")).toBe("voucher");
    expect(comprobanteDe("CHARTER")).toBe("voucher");
    expect(comprobanteDe(null)).toBe("voucher");
  });

  it("arma la ruta del boleto, no la del voucher", () => {
    expect(comprobantePath("ARC-2611-ABC", "boleto")).toBe("/reservas/ARC-2611-ABC/boleto");
    expect(comprobantePath("ARC-2611-ABC", "voucher")).toBe("/reservas/ARC-2611-ABC/voucher");
    expect(comprobanteTitle("boleto")).toBe("Boleto");
    expect(comprobanteTitle("voucher")).toBe("Voucher");
  });

  it("no le dice voucher al pasajero cuando le manda un boleto", () => {
    const mensaje = comprobanteMessage({ firstName: "Karina", shortCode: "XBJGLHGZ", kind: "boleto", url: "https://araucana.test/reservas/ABC/boleto" });
    expect(mensaje).toContain("te enviamos el boleto");
    expect(mensaje).not.toContain("voucher");
    expect(mensaje).toContain("/reservas/ABC/boleto");
  });

  it("mantiene el texto de voucher para traslados y excursiones", () => {
    const mensaje = comprobanteMessage({ firstName: "Karina", shortCode: "XBJGLHGZ", kind: "voucher", url: "https://araucana.test/reservas/ABC/voucher" });
    expect(mensaje).toContain("te enviamos el voucher");
  });
});
