import { describe, expect, it } from "vitest";
import { canCorrectManualPayment, canEditReservationTotal, canRegisterManualPayment } from "./admin-price";

/** Los estados reales de producción: reservas derivadas por agencia o colegio con importe 0. */

const manualPendiente = { provider: "MANUAL", status: "PENDING", receiptBlobPathname: null };
const manualAprobado = { provider: "MANUAL", status: "APPROVED", receiptBlobPathname: null };
const manualRechazado = { provider: "MANUAL", status: "REJECTED", receiptBlobPathname: null };
const conComprobante = { provider: "MANUAL", status: "PENDING", receiptBlobPathname: "comprobantes/x.pdf" };

describe("precio de una reserva", () => {
  it("pendiente de pago: se puede escribir el precio (sin pago o con uno rechazado)", () => {
    expect(canEditReservationTotal("PENDING_PAYMENT", null)).toBe(true);
    expect(canEditReservationTotal("PENDING_PAYMENT", manualPendiente)).toBe(true);
    expect(canEditReservationTotal("PENDING_PAYMENT", manualRechazado)).toBe(true);
  });

  it("confirmada sin plata registrada: también (las derivadas nacen así, con importe 0)", () => {
    expect(canEditReservationTotal("CONFIRMED", null)).toBe(true);
    expect(canEditReservationTotal("CONFIRMED", manualPendiente)).toBe(true);
    expect(canEditReservationTotal("CONFIRMED", manualRechazado)).toBe(true);
  });

  it("con un pago aprobado no se toca el precio: se corrige el pago", () => {
    expect(canEditReservationTotal("CONFIRMED", manualAprobado)).toBe(false);
    expect(canEditReservationTotal("PENDING_PAYMENT", manualAprobado)).toBe(false);
  });

  it("con un comprobante esperando revisión tampoco: primero se resuelve ese comprobante", () => {
    expect(canEditReservationTotal("CONFIRMED", conComprobante)).toBe(false);
    expect(canEditReservationTotal("PENDING_PAYMENT", conComprobante)).toBe(false);
  });

  it("cancelada nunca", () => {
    expect(canEditReservationTotal("CANCELLED", null)).toBe(false);
    expect(canEditReservationTotal("CANCELLED", manualPendiente)).toBe(false);
  });

  it("con el pago aprobado, corregir el pago sigue habilitado", () => {
    expect(canCorrectManualPayment("CONFIRMED", manualAprobado)).toBe(true);
    expect(canCorrectManualPayment("CONFIRMED", manualPendiente)).toBe(false);
  });

  it("una vez puesto el precio, la confirmada ya admite registrar el cobro", () => {
    expect(canRegisterManualPayment("CONFIRMED", 0, manualPendiente)).toBe(false);
    expect(canRegisterManualPayment("CONFIRMED", 18000000, manualPendiente)).toBe(true);
  });
});
