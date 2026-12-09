import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { prepareReceiptFile } from "./receipt-client";
import { receiptImageSize, receiptImageTargetBytes, receiptTransportBytes } from "./receipt-image";
import { normalizeReceipt } from "./receipt-normalization";

describe("compresión de comprobantes", () => {
  it("preserva las proporciones, incluidas las capturas largas, sin ampliar las chicas", () => {
    expect(receiptImageSize(600, 800)).toEqual({ width: 600, height: 800 });
    expect(receiptImageSize(800, 4000)).toEqual({ width: 800, height: 4000 });
    const { width, height } = receiptImageSize(3024, 4032);
    expect(width / height).toBeCloseTo(3 / 4, 3);
    expect(width).toBeGreaterThan(1500);
    expect(height).toBeLessThan(2100);
  });

  it("la API reduce un PNG grande, mantiene el fondo blanco y no vuelve a comprimir el JPG", async () => {
    const png = await sharp({ create: { width: 1250, height: 2000, channels: 4, background: "transparent" } })
      .png({ compressionLevel: 0 }).toBuffer();
    const original = new File([new Uint8Array(png)], "ticket.banco.png", { type: "image/png" });
    expect(original.size).toBeGreaterThan(receiptTransportBytes);
    const result = await normalizeReceipt(original);
    expect(result).toMatchObject({ name: "ticket.banco.jpg", type: "image/jpeg" });
    expect(result.size).toBeLessThan(receiptImageTargetBytes);
    const image = sharp(await result.arrayBuffer());
    expect(await image.metadata()).toMatchObject({ format: "jpeg", width: 1250, height: 2000 });
    expect([...(await image.resize(1, 1).raw().toBuffer())]).toEqual([255, 255, 255]);
    expect(await normalizeReceipt(result)).toBe(result);
    expect(await prepareReceiptFile(result)).toBe(result);
  });

  it("interpreta la orientación de cámara y evita redimensionar documentación de discapacidad", async () => {
    const bytes = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: "#ececea" } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const file = new File([new Uint8Array(bytes), new Uint8Array(receiptImageTargetBytes)], "foto.jpg", { type: "image/jpeg" });
    const result = await normalizeReceipt(file);
    const { width, height, orientation } = await sharp(await result.arrayBuffer()).metadata();
    expect(width).toBeLessThan(1600);
    expect(height / width).toBeCloseTo(1.5, 2);
    expect(orientation).toBeUndefined();
    expect(await prepareReceiptFile(file, true)).toBe(file);
    expect(await normalizeReceipt(file, { disabilityDocument: true })).toBe(file);
  });

  it("deja el PDF intacto y avisa antes de subir si el archivo no entra en el formulario", async () => {
    const pdf = new File(["%PDF-", new Uint8Array(receiptTransportBytes - 5)], "original.pdf", { type: "application/pdf" });
    expect(await prepareReceiptFile(pdf)).toBe(pdf);
    expect(await normalizeReceipt(pdf)).toBe(pdf);
    await expect(prepareReceiptFile(new File([pdf, "x"], pdf.name, { type: pdf.type }))).rejects.toThrow(/4 MB/);
    const broken = new File([new Uint8Array([255, 216, 255]), new Uint8Array(receiptTransportBytes)], "rota.jpg", { type: "image/jpeg" });
    await expect(prepareReceiptFile(broken)).rejects.toThrow(/4 MB/);
    await expect(normalizeReceipt(broken)).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });
});
