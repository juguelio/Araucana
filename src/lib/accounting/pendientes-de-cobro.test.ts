import { describe, expect, it } from "vitest";
import { saldoDeReserva, sumarPendientes, type Pendiente } from "./pendientes-de-cobro";

const reserva = { status: "CONFIRMED", currency: "ARS", totalCents: 10000, payment: null };
const pago = { status: "APPROVED", provider: "MANUAL", currency: "ARS", amountCents: 4500 };

describe("pendiente por servicio", () => {
  it("una reserva confirmada descuenta sólo pagos aprobados y conserva centavos", () => {
    expect(saldoDeReserva(reserva)).toBe(10000);
    expect(saldoDeReserva({ ...reserva, payment: { ...pago, status: "PENDING" } })).toBe(10000);
    expect(saldoDeReserva({ ...reserva, payment: { ...pago, amountCents: 4501 } })).toBe(5499);
    expect(saldoDeReserva({ ...reserva, payment: { ...pago, amountCents: 10001 } })).toBe(0);
  });
  it("excluye anuladas y sin cargo, y señala un pago aprobado en otra moneda", () => {
    expect(saldoDeReserva({ ...reserva, status: "CANCELLED" })).toBe(0);
    expect(saldoDeReserva({ ...reserva, payment: { ...pago, provider: "DISABILITY_DOCUMENT" } })).toBe(0);
    expect(saldoDeReserva({ ...reserva, payment: { ...pago, currency: "USD" } })).toBeNull();
    expect(saldoDeReserva({ ...reserva, payment: { ...pago, currency: "USD", amountCents: 1000, appliedCents: 10000 } })).toBe(0);
  });
  it("suma importes conocidos por moneda sin compensar el crédito de otro servicio", () => {
    const fila: Pendiente = { servicio: "especiales", moneda: "ARS", fecha: "", nombre: "", href: "", saldo: 100 };
    expect(sumarPendientes([fila, { ...fila, servicio: "aeropuerto", saldo: 2 }, { ...fila, moneda: "USD", saldo: 13 }, { ...fila, saldo: null }, { ...fila, saldo: -20 }]))
      .toEqual([["ARS", 102], ["USD", 13]]);
  });
});
