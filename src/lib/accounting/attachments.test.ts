import { describe, expect, it } from "vitest";
import { claveDeCobro, esTipoPermitido, parseClaveDeCobro, storageKeyDeComprobante } from "./attachments";

describe("comprobantes de contabilidad", () => {
  it("la clave de un cobro vuelve a separarse en viaje y cobro", () => {
    const clave = claveDeCobro("cmwavx32y", "3f2a");
    expect(clave).toBe("cmwavx32y:3f2a");
    expect(parseClaveDeCobro(clave)).toEqual({ tripId: "cmwavx32y", paymentId: "3f2a" });
    expect(parseClaveDeCobro("sin-separador")).toBeNull();
  });

  it("cada comprobante va a la carpeta de su tipo, con la extensión del contenido", () => {
    const egreso = storageKeyDeComprobante("ENTRY", "clx123", "Factura Taller.PDF", "application/pdf");
    const cobro = storageKeyDeComprobante("TRIP_PAYMENT", "trip1:pay1", "foto.jpg", "image/jpeg");
    expect(egreso).toMatch(/^contabilidad\/egresos\/clx123\/[0-9a-f]{12}\.pdf$/);
    expect(cobro).toMatch(/^contabilidad\/cobros\/trip1_pay1\/[0-9a-f]{12}\.jpg$/);
  });

  it("dos archivos con el mismo nombre no se pisan", () => {
    const a = storageKeyDeComprobante("ENTRY", "e1", "factura.pdf", "application/pdf");
    const b = storageKeyDeComprobante("ENTRY", "e1", "factura.pdf", "application/pdf");
    expect(a).not.toBe(b);
  });

  it("no se guarda cualquier cosa: sólo PDF e imágenes", () => {
    expect(esTipoPermitido("application/pdf")).toBe(true);
    expect(esTipoPermitido("image/jpeg")).toBe(true);
    expect(esTipoPermitido("image/png")).toBe(true);
    expect(esTipoPermitido("text/html")).toBe(false);
    expect(esTipoPermitido("application/x-msdownload")).toBe(false);
  });

  it("un tipo desconocido no rompe la ruta: cae a .bin", () => {
    expect(storageKeyDeComprobante("ENTRY", "e1", "x", "application/zip")).toMatch(/\.bin$/);
  });
});
