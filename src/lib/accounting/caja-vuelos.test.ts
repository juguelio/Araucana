import { describe, expect, it } from "vitest";
import type { MovimientoCaja } from "./caja-detalle";
import { agruparPorVuelo, agruparVuelosPorDia } from "./caja-vuelos";
import { SIN_MEDIO } from "./caja";

const vuelo = { id: "f1", number: "JA3182", direction: "ARRIVAL", origin: "AEP", destination: "CPC",
  scheduledAt: new Date("2026-12-04T12:30:00-03:00") };
function traslado(reservationId: string, flight: typeof vuelo | null = vuelo) {
  return { reservationId, flight, direction: flight?.direction ?? vuelo.direction, flightNumber: flight?.number ?? "wj 3182",
    serviceDate: flight?.scheduledAt ?? vuelo.scheduledAt };
}
function cobro(id: string, importe: number, medio = "CASH", fecha = "2026-11-30"): MovimientoCaja {
  return { tipo: "cobro", servicio: "aeropuerto", id, fecha, medio, importe, concepto: id, referencia: "" };
}

describe("Caja por vuelo", () => {
  it("suma por vuelo, fecha de cobro y medio sin duplicar los traslados que también tienen una nave asignada", () => {
    const cobros = [cobro("1", 1000), cobro("2", 509, "TRANSFER"), cobro("3", 100, "CASH", "2026-11-26")];
    const { filas, total } = agruparPorVuelo(cobros, [traslado("1"), traslado("2", null), traslado("3")], [vuelo], "");
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ numero: "JA3182", dia: "2026-12-04", hora: "12:30", cantidad: 3, importe: 1609 });
    expect(filas[0].porDia).toEqual(new Map([["2026-11-30", 1509], ["2026-11-26", 100]]));
    expect(filas[0].porMedio).toEqual(new Map([["CASH", 1100], ["TRANSFER", 509]]));
    expect(total.importe).toBe(1609);
  });

  it("distingue fechas, sentidos y horarios del mismo número y conserva los vuelos sin ingresos", () => {
    const partida = { ...vuelo, id: "f2", direction: "DEPARTURE" };
    const otroDia = { ...vuelo, id: "f3", scheduledAt: new Date("2026-12-05T01:05:00-03:00") };
    const otraHora = { ...vuelo, id: "f4", scheduledAt: new Date("2026-12-04T15:15:00-03:00") };
    const entradas = [traslado("a"), traslado("b", partida), traslado("c", otroDia), traslado("d", null)];
    const { filas, cantidadVuelos } = agruparPorVuelo([cobro("a", 10), cobro("b", 20), cobro("d", 30)], entradas, [otraHora], "");
    expect(cantidadVuelos).toBe(5);
    expect(filas[0]).toMatchObject({ id: "f3", importe: 0 });
    expect(filas.find(f => f.id === "f1")?.importe).toBe(10);
    expect(filas.find(f => f.id === "f2")?.importe).toBe(20);
    expect(filas.find(f => f.id === "f4")?.importe).toBe(0);
    expect(filas.find(f => !f.hora)?.importe).toBe(30);
  });

  it("mantiene los cobros sin vuelo en su propia fila y aísla las reservas por forma de pago", () => {
    const entrada = [cobro("a", 10), cobro("b", 30, SIN_MEDIO), cobro("c", 15, SIN_MEDIO), cobro("d", 60, "CARD")];
    const { filas, total, cantidadVuelos } = agruparPorVuelo(entrada, [traslado("a"), traslado("b"), traslado("d")], [], SIN_MEDIO);
    expect(cantidadVuelos).toBe(1);
    expect(filas.map(f => [f.numero, f.cobros.map(c => c.id)])).toEqual([["JA3182", ["b"]], ["Sin vuelo identificado", ["c"]]]);
    expect(total).toMatchObject({ cantidad: 2, importe: 45 });
  });

  it("agrupa las salidas del mismo día, prioriza el día elegido y reconcilia sus subtotales", () => {
    const partida = { ...vuelo, id: "f2", number: "JA3183", direction: "DEPARTURE" };
    const otroDia = { ...vuelo, id: "f3", scheduledAt: new Date("2026-12-05T01:05:00-03:00") };
    const entradas = [cobro("a", 100), cobro("b", 200, "TRANSFER"), cobro("c", 300, "TRANSFER"), cobro("d", 50)];
    const { filas, total } = agruparPorVuelo(entradas, [traslado("a"), traslado("b", partida), traslado("c", otroDia)], [], "");
    const dias = agruparVuelosPorDia(filas, "2026-12-04");
    expect(dias.map(d => d.dia)).toEqual(["2026-12-04", "2026-12-05", ""]);
    expect(dias[0].vuelos.map(v => v.id)).toEqual(["f1", "f2"]);
    expect(dias.map(d => d.total.importe)).toEqual([300, 300, 50]);
    expect(dias[0].total.porMedio).toEqual(new Map([["CASH", 100], ["TRANSFER", 200]]));
    expect(dias.reduce((suma, d) => suma + d.total.importe, 0)).toBe(total.importe);
    expect(dias.reduce((suma, d) => suma + d.total.cantidad, 0)).toBe(total.cantidad);
  });

  it("mantiene los grupos por fecha y solo sus transferencias cuando se filtra el medio", () => {
    const otroDia = { ...vuelo, id: "f2", scheduledAt: new Date("2026-12-05T01:05:00-03:00") };
    const entradas = [cobro("a", 100), cobro("b", 200, "TRANSFER"), cobro("c", 300, "TRANSFER")];
    const { filas, total } = agruparPorVuelo(entradas, [traslado("a"), traslado("b"), traslado("c", otroDia)], [], "TRANSFER");
    const dias = agruparVuelosPorDia(filas, "2026-12-04");
    expect(dias).toHaveLength(2);
    expect(dias.map(d => d.total.importe)).toEqual([200, 300]);
    expect(dias.every(d => !d.total.porMedio.has("CASH"))).toBe(true);
    expect(dias.reduce((suma, d) => suma + d.total.importe, 0)).toBe(total.importe);
  });
});
