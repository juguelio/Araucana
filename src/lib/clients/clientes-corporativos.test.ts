import { describe, expect, it } from "vitest";
import { ORDENES, agruparPorCliente, claveDeCliente, filtrarClientes, leerOrden, ordenarClientes, pagosDelViaje, plataDelViaje, plataPorMes, plataPorMoneda, rankingDeClientes, type ViajeContable } from "./clientes-corporativos";

let n = 0;
const viaje = (client: string, fecha: string, total: number | null, pagos: string[] = [], extra: Partial<ViajeContable> = {}): ViajeContable => ({
  id: `v${++n}`, client, serviceDate: new Date(`${fecha}T00:00:00Z`), status: "CONFIRMED", billingMode: total == null ? "UNKNOWN" : "FIXED",
  currency: "ARS", totalCents: total, invoice: null, payments: pagos.map((amount) => ({ date: fecha, amount, note: "" })), ...extra
});

describe("Clientes corporativos", () => {
  it("une los nombres escritos distinto", () => {
    expect(claveDeCliente("  ATÉN  Neuquén ")).toBe("aten neuquen");
  });

  it("mantiene los cobros históricos sin referencia y admite registros parcialmente cargados", () => {
    expect(pagosDelViaje([null, {amount:"12,35", date:7}, {amount:16}, {amount:"3", kind:"DEPOSIT", note:"Banco"}])).toEqual([
      {amount:"12,35", date:"", note:"", kind:undefined}, {amount:"3", date:"", note:"Banco", kind:"DEPOSIT"}
    ]);
  });

  it("calcula facturado, aplicado y saldo de un viaje", () => {
    expect(plataDelViaje(viaje("A", "2026-11-02", 500_000_00, ["200000", "50000,50"]))).toEqual({ facturado: 500_000_00, aplicado: 250_000_50, saldo: 249_999_50, noSuma: false });
    expect(plataDelViaje(viaje("A", "2026-11-02", null, ["1000"]))).toMatchObject({ facturado: null, saldo: null, aplicado: 1000_00 });
    expect(plataDelViaje(viaje("A", "2026-11-02", 9_00, ["9"], { status: "CANCELLED" }))).toMatchObject({ facturado: 0, aplicado: 0, noSuma: true });
    expect(plataDelViaje(viaje("A", "2026-11-02", 9_00, [], { billingMode: "INCLUDED" })).noSuma).toBe(true);
  });

  it("no mezcla monedas y cuenta los viajes sin importe acordado", () => {
    const plata = plataPorMoneda([viaje("A", "2026-11-02", 100_00, ["40"]), viaje("A", "2026-11-03", null), viaje("A", "2026-11-04", 50_00, [], { currency: "USD" })]);
    expect(plata).toEqual([
      { moneda: "ARS", viajes: 2, facturado: 100_00, cobrado: 40_00, saldo: 60_00, porConfirmar: 1 },
      { moneda: "USD", viajes: 1, facturado: 50_00, cobrado: 0, saldo: 50_00, porConfirmar: 0 }
    ]);
  });

  it("imputa la seña a la deuda en pesos y la cuenta como ingreso recibido en dólares", () => {
    const viajeEnPesos = viaje("A", "2026-11-02", 50_000_00, [], { payments: [
      { date: "2026-11-02", amount: "10.25", currency: "USD", appliedAmount: "15000", kind: "DEPOSIT" },
      { date: "2026-11-02", amount: "5000" }
    ] });

    expect(plataPorMoneda([viajeEnPesos])).toEqual([
      { moneda: "ARS", viajes: 1, facturado: 50_000_00, cobrado: 5_000_00, saldo: 30_000_00, porConfirmar: 0 },
      { moneda: "USD", viajes: 0, facturado: 0, cobrado: 10_25, saldo: 0, porConfirmar: 0 }
    ]);
    expect(plataPorMes([viajeEnPesos], 2026, "ARS")[10]).toMatchObject({ aplicado: 20_000_00 });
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
    expect(meses[2]).toEqual({ mes: 3, facturado: 150_00, aplicado: 100_00, viajes: 2 });
    expect(meses.reduce((t, m) => t + m.facturado, 0)).toBe(150_00);
  });
});

describe("Buscar y ordenar clientes", () => {
  // «Distrito» y «distrito» ya se agrupan en un solo cliente: la clave no distingue mayúsculas.
  const clientes = () => agruparPorCliente([
    viaje("Distrito", "2026-03-01", 100_000_00),
    viaje("distrito", "2026-04-01", 20_000_00),
    viaje("Ruca Che Neuquen Vive", "2026-05-01", 50_000_00),
    viaje("ATÉN", "2026-06-01", 10_000_00, ["10.000"])
  ], []);

  it("busca sin acentos ni mayúsculas, por cualquier parte del nombre", () => {
    expect(filtrarClientes(clientes(), "aten").map((c) => c.nombre)).toEqual(["ATÉN"]);
    expect(filtrarClientes(clientes(), "NEUQUEN").map((c) => c.nombre)).toEqual(["Ruca Che Neuquen Vive"]);
    expect(filtrarClientes(clientes(), "distr")).toHaveLength(1);
  });

  it("sin búsqueda devuelve todo y con algo que no existe, nada", () => {
    expect(filtrarClientes(clientes(), "  ")).toHaveLength(3);
    expect(filtrarClientes(clientes(), "zzz")).toEqual([]);
  });

  it("por defecto ordena por plata: el que más deja arriba", () => {
    const orden = ordenarClientes(clientes(), "plata");
    expect(orden.map((c) => c.nombre)).toEqual(["Distrito", "Ruca Che Neuquen Vive", "ATÉN"]);
    const c = clientes();
    expect(ordenarClientes(c, "plata").map((x) => x.clave)).toEqual(rankingDeClientes(c).map((x) => x.clave));
  });

  it("alfabético ordena por nombre sin importar mayúsculas ni acentos", () => {
    expect(ordenarClientes(clientes(), "alfabetico").map((c) => c.nombre))
      .toEqual(["ATÉN", "Distrito", "Ruca Che Neuquen Vive"]);
  });

  it("por viajes y por deuda ordenan por su criterio", () => {
    expect(ordenarClientes(clientes(), "viajes")[0].nombre).toBe("Distrito"); // 2 viajes
    expect(ordenarClientes(clientes(), "deuda")[0].nombre).toBe("Distrito");
  });

  it("un orden inventado en la URL cae en el de siempre", () => {
    expect(leerOrden("alfabetico")).toBe("alfabetico");
    expect(leerOrden("cualquiera")).toBe("plata");
    expect(leerOrden(undefined)).toBe("plata");
    expect(ORDENES[0].id).toBe("plata");
  });
});

describe("La ficha fiscal viaja con el cliente a Contabilidad (5-dic)", () => {
  const viaje = (client: string, totalCents: number | null = 100_000): ViajeContable => ({
    id: `v-${client}-${totalCents}`, client, serviceDate: new Date("2026-03-10"), status: "CONFIRMED",
    billingMode: "PER_TRIP", currency: "ARS", totalCents, payments: [], invoice: null
  });

  it("el cliente con ficha trae CUIT, condición y razón social", () => {
    const [cliente] = agruparPorCliente([viaje("Minera Ejemplo SA")], [{
      name: "Minera Ejemplo SA", legalName: "Minera Ejemplo S.A.", cuit: "30-71472106-9", taxCondition: "Responsable Inscripto"
    }]);
    expect(cliente.enLista).toBe(true);
    expect(cliente.ficha).toMatchObject({ cuit: "30-71472106-9", taxCondition: "Responsable Inscripto", legalName: "Minera Ejemplo S.A." });
  });

  it("el que no tiene ficha queda con ficha en null, sin inventarle datos", () => {
    const [cliente] = agruparPorCliente([viaje("Ruca Che")], []);
    expect(cliente).toMatchObject({ enLista: false, ficha: null, nombre: "Ruca Che" });
  });

  it("se busca por CUIT con o sin guiones y por razón social", () => {
    const clientes = agruparPorCliente([viaje("Minera Ejemplo SA"), viaje("Ruca Che")], [{
      name: "Minera Ejemplo SA", legalName: "Minera Ejemplo S.A.", cuit: "30-71472106-9", taxCondition: "Responsable Inscripto"
    }]);
    expect(filtrarClientes(clientes, "30714721069")).toHaveLength(1);
    expect(filtrarClientes(clientes, "30-71472106-9")[0].nombre).toBe("Minera Ejemplo SA");
    expect(filtrarClientes(clientes, "minera ejemplo s.a.")[0].nombre).toBe("Minera Ejemplo SA");
    expect(filtrarClientes(clientes, "ruca")[0].nombre).toBe("Ruca Che");
  });
});
