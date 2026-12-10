import { describe, expect, it } from "vitest";
import { cobradoresDeReservas, resumenDeCaja, servicioDeCaja, type RegistroDePago } from "./caja-detalle";
import { SIN_MEDIO } from "./caja";
import type { AccountingExpenseRecord, AccountingIncomeItem } from "./types";

function pago(extra: Partial<AccountingIncomeItem> = {}): AccountingIncomeItem {
  return { id: "r1", source: "reservation", code: "ARC-1", shortCode: "ABCD", bookingMode: "AIRPORT", description: "",
    amountCents: 12005, currency: "ARS", occurredAt: new Date("2026-12-01T02:30:00Z"), status: "CONFIRMED",
    vehicleId: "v", vehicleName: "10", driverId: "asignado", driverName: "Chofer del viaje", routeLabel: "",
    routeFrom: "Aeropuerto", routeTo: "Centro", paymentStatus: "APPROVED", method: "efectivo", ...extra };
}
const registrado: RegistroDePago = { entityId: "r1", actorId: "cobro", actorName: null, actorRole: "DRIVER", action: "PAYMENT_REGISTERED" };
const egreso: AccountingExpenseRecord = { id: "g", category: "TOLL", occurredAt: new Date("2026-11-30"),
  amountCents: 505, currency: "ARS", method: "CASH", vehicle: null, user: null, vendor: null, salaryPeriod: null, notes: null };

describe("Caja por servicio y chofer", () => {
  it("reconcilia cada medio con el saldo sin sumar confirmaciones impagas, otras monedas ni anulaciones", () => {
    const caja = resumenDeCaja([
      pago(), pago({ id: "r2", paymentStatus: "PENDING", amountCents: 3000 }),
      pago({ id: "r3", amountCents: 20000, currency: "USD" }),
      pago({ id: "r4", amountCents: 3500, bookingMode: "SEATED", method: "tarjeta débito" }),
      pago({ id: "v1", source: "special-trip", paymentStatus: "Seña", method: "TR", amountCents: 4500, occurredAt: new Date("2026-11-30") }),
      pago({ id: "v2", source: "special-trip", status: "CANCELLED", paymentStatus: "Pago", method: null, amountCents: 500 })
    ], [egreso, { ...egreso, voidedAt: new Date() }, { ...egreso, currency: "USD" }], "ARS", new Map());
    expect(caja.saldo).toEqual({ currency: "ARS", ingresosCents: 20505, egresosCents: 505, saldoCents: 20000, movimientosSinMedio: 1 });
    expect(caja.importeConfirmado).toBe(3000);
    expect(caja.porServicio.map(g => [g.id, g.cantidad, g.importe])).toEqual([
      ["aeropuerto", 1, 12005], ["publico", 1, 3500], ["especiales", 2, 5000]
    ]);
    expect(caja.total.porMedio).toEqual(new Map([["CASH", 12005], ["CARD", 3500], ["TRANSFER", 4500], [SIN_MEDIO, 500]]));
    expect(caja.porChofer).toMatchObject([{ id: "sin-dato", cantidad: 4, importe: 20505 }]);
    expect(caja.movimientos.find(m => m.id === "r1")).toMatchObject({ fecha: "2026-11-30", hora: "23:30" });
    expect(caja.movimientos.find(m => m.id === "v1")).toMatchObject({ fecha: "2026-11-30" });
  });

  it("identifica al chofer que registró el pago y nunca se lo imputa automáticamente al asignado", () => {
    const cobradores = cobradoresDeReservas([registrado, { ...registrado, entityId: "r2", actorRole: "ADMIN" },
      { ...registrado, entityId: "r3", action: "PAYMENT_APPROVED" }, { ...registrado, entityId: "r3" }],
      new Map([["cobro", "Ana"]]));
    const caja = resumenDeCaja([pago(), pago({ id: "r2" }), pago({ id: "r3" }), pago({ id: "r4" })], [], "ARS", cobradores);
    expect(caja.porChofer[0]).toMatchObject({ id: "chofer-cobro", nombre: "Ana", cantidad: 1 });
    expect(caja.porChofer.find(g => g.tipo === "oficina")?.cantidad).toBe(1);
    expect(caja.porChofer.find(g => g.tipo === "sin-dato")?.cantidad).toBe(2);
    expect(caja.porChofer.reduce((s, g) => s + g.importe, 0)).toBe(caja.total.importe);
  });

  it("respeta la reversión, el nuevo cobrador y la identidad guardada en la orden", () => {
    const reverso = { ...registrado, action: "PAYMENT_REVERSED" };
    expect(cobradoresDeReservas([reverso, registrado], new Map()).get("r1")?.tipo).toBe("sin-dato");
    const vigente = { ...registrado, actorId: "otro", actorName: "Carlos" };
    expect(cobradoresDeReservas([vigente, reverso, registrado], new Map()).get("r1")?.nombre).toBe("Carlos");
  });

  it("no confunde Chapelco ni modalidades históricas desconocidas con el servicio público", () => {
    expect(servicioDeCaja(pago({ bookingMode: "CHAPELCO" }))).toBe("chapelco");
    expect(servicioDeCaja(pago({ bookingMode: "DESCONOCIDO" }))).toBe("otros");
    expect(resumenDeCaja([], [], "USD", new Map()).saldo.saldoCents).toBe(0);
  });
});
