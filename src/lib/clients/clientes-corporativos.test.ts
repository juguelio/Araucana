import { describe, expect, it } from "vitest";
import { agruparPorCliente, claveDeCliente, plataDelViaje, plataPorMes, plataPorMoneda, rankingDeClientes, type ViajeContable } from "./clientes-corporativos";

let n = 0;
const viaje = (client: string, fecha: string, total: number | null, pagos: string[] = [], extra: Partial<ViajeContable> = {}): ViajeContable => ({
  id: `v${++n}`, client, serviceDate: new Date(`${fecha}T00:00:00Z`), status: "CONFIRMED", billingMode: total == null ? "UNKNOWN" : "FIXED",
  currency: "ARS", totalCents: total, invoice: null, payments: pagos.map((amount) => ({ date: fecha, amount, note: "" })), ...extra
});

describe("Clientes corporativos", () => {
  it("une los nombres escritos distinto", () => {
    expect(claveDeCliente("  ATÉN  Neuquén ")).toBe("aten neuquen");
  });

  it("calcula facturado, cobrado y saldo de un viaje", () => {
    expect(plataDelViaje(viaje("A", "2026-11-02", 500_000_00, ["200000", "50000,50"]))).toEqual({ facturado: 500_000_00, cobrado: 250_000_50, saldo: 249_999_50, noSuma: false });
    expect(plataDelViaje(viaje("A", "2026-11-02", null, ["1000"]))).toMatchObject({ facturado: null, saldo: null, cobrado: 1000_00 });
    expect(plataDelViaje(viaje("A", "2026-11-02", 9_00, ["9"], { status: "CANCELLED" }))).toMatchObject({ facturado: 0, cobrado: 0, noSuma: true });
    expect(plataDelViaje(viaje("A", "2026-11-02", 9_00, [], { billingMode: "INCLUDED" })).noSuma).toBe(true);
  });

  it("no mezcla monedas y cuenta los viajes sin importe acordado", () => {
    const plata = plataPorMoneda([viaje("A", "2026-11-02", 100_00, ["40"]), viaje("A", "2026-11-03", null), viaje("A", "2026-11-04", 50_00, [], { currency: "USD" })]);
    expect(plata).toEqual([
      { moneda: "ARS", viajes: 2, facturado: 100_00, cobrado: 40_00, saldo: 60_00, porConfirmar: 1 },
      { moneda: "USD", viajes: 1, facturado: 50_00, cobrado: 0, saldo: 50_00, porConfirmar: 0 }
    ]);
  });

  it("agrupa por cliente: con la ficha toma su nombre, sin ficha el más escrito", () => {
    const clientes = agruparPorCliente([
      viaje("ATEN", "2026-10-01", 100_00), viaje("aten ", "2026-11-01", 300_00), viaje("Colegio Prueba", "2026-11-05", 50_00),
      viaje("colegio prueba", "2026-11-09", 50_00), viaje("Colegio  Prueba", "2026-11-10", 50_00)
    ], [{ name: "Atén" }]);
    const aten = clientes.find((c) => c.clave === "aten")!;
    expect(aten).toMatchObject({ nombre: "Atén", enLista: true, ultimoViaje: new Date("2026-11-01T00:00:00Z") });
    expect(aten.plata[0].facturado).toBe(400_00);
    expect(clientes.find((c) => c.clave === "colegio prueba")).toMatchObject({ nombre: "Colegio Prueba", enLista: false });
    expect(rankingDeClientes(clientes).map((c) => c.nombre)).toEqual(["Atén", "Colegio Prueba"]);
  });

  it("reparte la plata del año por mes, en una moneda", () => {
    const meses = plataPorMes([viaje("A", "2026-03-10", 100_00, ["100"]), viaje("A", "2026-03-20", 50_00), viaje("A", "2025-03-01", 999_00)], 2026, "ARS");
    expect(meses[2]).toEqual({ mes: 3, facturado: 150_00, cobrado: 100_00, viajes: 2 });
    expect(meses.reduce((t, m) => t + m.facturado, 0)).toBe(150_00);
  });
});
