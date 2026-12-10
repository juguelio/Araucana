import { describe, expect, it } from "vitest";
import { arqueoPorMedio, normalizarMedio, SIN_MEDIO, totalesDeCaja } from "./caja";

const ingreso = (amountCents: number, method?: string | null, currency = "ARS") => ({
  source: "reservation" as const,
  paymentStatus: "APPROVED",
  amountCents,
  currency,
  method
});

const egreso = (amountCents: number, method?: string | null, extra: { currency?: string; voidedAt?: Date | null } = {}) => ({
  amountCents,
  currency: extra.currency ?? "ARS",
  method,
  voidedAt: extra.voidedAt ?? null
});

describe("normalizarMedio", () => {
  it("acepta los medios del catálogo sin importar cómo se escribieron", () => {
    // Los valores que hay HOY en producción en Payment.method: si alguno cae en «sin medio»,
    // el arqueo muestra cero ingresos por medio y la pantalla miente.
    expect(normalizarMedio("transferencia")).toBe("TRANSFER");
    expect(normalizarMedio("Transferencia")).toBe("TRANSFER");
    expect(normalizarMedio("TRANSFERENCIA")).toBe("TRANSFER");
    expect(normalizarMedio("efectivo")).toBe("CASH");
    expect(normalizarMedio("Efectivo")).toBe("CASH");
    expect(normalizarMedio("efect")).toBe("CASH");
    expect(normalizarMedio("Tarjeta")).toBe("CARD");
    expect(normalizarMedio("tarjeta debito")).toBe("CARD");
    expect(normalizarMedio("Tarjeta de credito")).toBe("CARD");
    expect(normalizarMedio("voucher")).toBe("OTHER");
    expect(normalizarMedio("  Efectívo ")).toBe("CASH");
    // Lo que no se reconoce no se adivina.
    expect(normalizarMedio("cheque diferido")).toBe(SIN_MEDIO);
    expect(normalizarMedio("cash")).toBe("CASH");
    expect(normalizarMedio(" Transfer ")).toBe("TRANSFER");
    expect(normalizarMedio("CARD")).toBe("CARD");
  });

  it("manda lo desconocido o vacío a sin medio, no lo adivina", () => {
    expect(normalizarMedio(null)).toBe(SIN_MEDIO);
    expect(normalizarMedio(undefined)).toBe(SIN_MEDIO);
    expect(normalizarMedio("")).toBe(SIN_MEDIO);
    expect(normalizarMedio("MERCADO_PAGO")).toBe(SIN_MEDIO);
  });
});

describe("arqueoPorMedio", () => {
  it("incluye el importe aprobado y la seña del viaje, incluso con reservas pendientes en el informe", () => {
    const filas = arqueoPorMedio([
      ingreso(12_000, "TRANSFER"),
      { ...ingreso(80_000, null), paymentStatus: null },
      { ...ingreso(40_000, null), paymentStatus: "REJECTED" },
      { ...ingreso(20_000, null), paymentStatus: "PENDING" },
      { ...ingreso(5_000, "TRANSFER"), source: "special-trip", paymentStatus: "Seña" }
    ], []);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ ingresosCents: 17_000, movimientos: 2 });
  });

  it("cruza ingresos y egresos del mismo medio", () => {
    const filas = arqueoPorMedio([ingreso(100_000, "CASH"), ingreso(50_000, "CASH")], [egreso(30_000, "CASH")]);

    expect(filas).toEqual([
      {
        medio: "CASH",
        label: "Efectivo",
        currency: "ARS",
        ingresosCents: 150_000,
        egresosCents: 30_000,
        saldoCents: 120_000,
        movimientos: 3
      }
    ]);
  });

  it("no suma una moneda con otra: misma fila sólo si coincide medio y moneda", () => {
    const filas = arqueoPorMedio([ingreso(100_000, "TRANSFER", "ARS"), ingreso(20_000, "TRANSFER", "USD")], []);

    expect(filas.map((fila) => [fila.currency, fila.saldoCents])).toEqual([
      ["ARS", 100_000],
      ["USD", 20_000]
    ]);
  });

  it("deja afuera el egreso anulado", () => {
    const filas = arqueoPorMedio(
      [ingreso(80_000, "CASH")],
      [egreso(80_000, "CASH", { voidedAt: new Date("2026-12-01T00:00:00.000Z") })]
    );

    expect(filas[0]).toMatchObject({ ingresosCents: 80_000, egresosCents: 0, saldoCents: 80_000, movimientos: 1 });
  });

  it("junta los movimientos sin medio en su propia fila", () => {
    const filas = arqueoPorMedio([ingreso(10_000, null)], [egreso(4_000, "")]);
    const sinMedio = filas.find((fila) => fila.medio === SIN_MEDIO);

    expect(sinMedio).toMatchObject({ ingresosCents: 10_000, egresosCents: 4_000, saldoCents: 6_000, movimientos: 2 });
    expect(sinMedio?.label).toBe("Sin medio registrado");
  });

  it("ordena efectivo primero y lo que falta completar al final", () => {
    const filas = arqueoPorMedio(
      [ingreso(1, "OTHER"), ingreso(1, null), ingreso(1, "CARD"), ingreso(1, "TRANSFER"), ingreso(1, "CASH")],
      []
    );

    expect(filas.map((fila) => fila.medio)).toEqual(["CASH", "TRANSFER", "CARD", "OTHER", SIN_MEDIO]);
  });

  it("devuelve saldo negativo cuando se gastó más de lo que entró por ese medio", () => {
    const filas = arqueoPorMedio([ingreso(10_000, "CARD")], [egreso(25_000, "CARD")]);

    expect(filas[0].saldoCents).toBe(-15_000);
  });

  it("sin movimientos no inventa filas", () => {
    expect(arqueoPorMedio([], [])).toEqual([]);
  });
});

describe("totalesDeCaja", () => {
  it("suma por moneda y cuenta cuántos movimientos quedaron sin medio", () => {
    const filas = arqueoPorMedio(
      [ingreso(100_000, "CASH"), ingreso(50_000, null), ingreso(10_000, "TRANSFER", "USD")],
      [egreso(20_000, "CASH")]
    );

    const totales = totalesDeCaja(filas);

    expect(totales).toEqual([
      { currency: "ARS", ingresosCents: 150_000, egresosCents: 20_000, saldoCents: 130_000, movimientosSinMedio: 1 },
      { currency: "USD", ingresosCents: 10_000, egresosCents: 0, saldoCents: 10_000, movimientosSinMedio: 0 }
    ]);
  });

  it("sin filas no hay totales (un total en cero esconde la falta de datos)", () => {
    expect(totalesDeCaja([])).toEqual([]);
  });
});
