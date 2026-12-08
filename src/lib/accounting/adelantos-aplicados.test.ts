import { describe, expect, it } from "vitest";
import { repartirAdelantos } from "./service";

/**
 * El reparto del pago entre adelantos (#607). Sale de un bug real: registrar cualquier pago marcaba
 * TODOS los adelantos del mes como descontados, sin mirar la moneda ni cuánto se aplicó. Con eso, un
 * adelanto de US$ 50 desaparecía al pagar el sueldo en pesos y se terminaba pagando dos veces.
 */

const adelanto = (id: string, amountCents: number, appliedCents = 0) => ({ id, amountCents, appliedCents });

describe("reparto de un pago entre adelantos", () => {
  it("un pago que alcanza cubre el adelanto entero", () => {
    const [fila] = repartirAdelantos([adelanto("a", 20_000)], 100_000);
    expect(fila).toEqual({ id: "a", aplicarCents: 20_000, quedaPendienteCents: 0, completo: true });
  });

  it("un pago menor deja saldo pendiente en vez de darlo por descontado", () => {
    const [fila] = repartirAdelantos([adelanto("a", 20_000)], 5_000);
    expect(fila).toEqual({ id: "a", aplicarCents: 5_000, quedaPendienteCents: 15_000, completo: false });
  });

  it("con dos adelantos aplica en orden de entrega hasta agotar el pago", () => {
    const reparto = repartirAdelantos([adelanto("viejo", 10_000), adelanto("nuevo", 10_000)], 15_000);
    expect(reparto[0]).toMatchObject({ id: "viejo", aplicarCents: 10_000, completo: true });
    expect(reparto[1]).toMatchObject({ id: "nuevo", aplicarCents: 5_000, quedaPendienteCents: 5_000, completo: false });
  });

  it("no aplica nada si el pago es cero", () => {
    for (const fila of repartirAdelantos([adelanto("a", 20_000)], 0)) {
      expect(fila.aplicarCents).toBe(0);
      expect(fila.completo).toBe(false);
    }
  });

  it("no vuelve a aplicar lo que ya se había aplicado antes", () => {
    const [fila] = repartirAdelantos([adelanto("a", 20_000, 15_000)], 3_000);
    expect(fila).toEqual({ id: "a", aplicarCents: 3_000, quedaPendienteCents: 2_000, completo: false });
  });

  it("un adelanto ya aplicado entero no vuelve a descontarse", () => {
    const [fila] = repartirAdelantos([adelanto("a", 20_000, 20_000)], 100_000);
    expect(fila).toMatchObject({ aplicarCents: 0, quedaPendienteCents: 0, completo: true });
  });

  it("nunca aplica más que el importe del pago, aunque sobren adelantos", () => {
    const reparto = repartirAdelantos([adelanto("a", 10_000), adelanto("b", 10_000)], 12_000);
    const total = reparto.reduce((suma, fila) => suma + fila.aplicarCents, 0);
    expect(total).toBe(12_000);
  });

  it("un importe negativo o con decimales no rompe: se trunca y no se aplica de más", () => {
    expect(repartirAdelantos([adelanto("a", 20_000)], -500)[0].aplicarCents).toBe(0);
    expect(repartirAdelantos([adelanto("a", 20_000)], 1_234.87)[0].aplicarCents).toBe(1_234);
  });
});
