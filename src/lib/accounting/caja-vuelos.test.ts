import { describe, expect, it } from "vitest";
import type { MovimientoCaja } from "./caja-detalle";
import { agruparPorVuelo } from "./caja-vuelos";
import { SIN_MEDIO } from "./caja";

const dia = "2026-12-04";
const vuelo = { id: "f1", number: "JA3182", direction: "ARRIVAL", origin: "AEP", destination: "CPC",
  scheduledAt: new Date("2026-12-04T12:30:00-03:00") };
function traslado(reservationId: string, flight: typeof vuelo | null = vuelo) {
  return { reservationId, flight, direction: flight?.direction ?? vuelo.direction, flightNumber: flight?.number ?? "wj 3182",
    serviceDate: flight?.scheduledAt ?? vuelo.scheduledAt };
}
function cobro(id: string, importe: number, medio = "CASH", fecha = dia): MovimientoCaja {
  return { tipo: "cobro", servicio: "aeropuerto", id, fecha, medio, importe, concepto: id, referencia: "" };
}

describe("Caja por vuelo", () => {
  it("suma los cobros del día sin duplicar vuelos con una nave asignada", () => {
    const cobros = [cobro("1", 1000), cobro("2", 509, "TRANSFER"), cobro("3", 100, "CASH", "2026-12-03")];
    const { filas, total } = agruparPorVuelo(cobros, [traslado("1"), traslado("2", null), traslado("3")], [vuelo], dia, "");
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ numero: "JA3182", dia, hora: "12:30", cantidad: 2, importe: 1509 });
    expect(filas[0].porMedio).toEqual(new Map([["CASH", 1000], ["TRANSFER", 509]]));
    expect(total.importe).toBe(1509);
  });

  it("distingue fechas, sentidos y horarios del mismo número y conserva los vuelos sin ingresos", () => {
    const partida = { ...vuelo, id: "f2", direction: "DEPARTURE" };
    const otroDia = { ...vuelo, id: "f3", scheduledAt: new Date("2026-12-05T01:05:00-03:00") };
    const otraHora = { ...vuelo, id: "f4", scheduledAt: new Date("2026-12-04T15:15:00-03:00") };
    const entradas = [traslado("a"), traslado("b", partida), traslado("c", otroDia), traslado("d", null)];
    const { filas } = agruparPorVuelo([cobro("a", 10), cobro("b", 20), cobro("d", 30)], entradas, [otraHora], dia, "");
    expect(filas).toHaveLength(4);
    expect(filas.some(f => f.id === "f3")).toBe(false);
    expect(filas.find(f => f.id === "f1")?.importe).toBe(10);
    expect(filas.find(f => f.id === "f2")?.importe).toBe(20);
    expect(filas.find(f => f.id === "f4")?.importe).toBe(0);
    expect(filas.find(f => !f.hora)?.importe).toBe(30);
  });

  it("excluye los cobros sin fecha de vuelo identificada y aísla el medio elegido", () => {
    const entrada = [cobro("a", 10), cobro("b", 30, SIN_MEDIO), cobro("c", 15, SIN_MEDIO), cobro("d", 60, "CARD")];
    const { filas, total, totalDia } = agruparPorVuelo(entrada, [traslado("a"), traslado("b"), traslado("d")], [], dia, SIN_MEDIO);
    expect(filas.map(f => [f.numero, f.cobros.map(c => c.id)])).toEqual([["JA3182", ["b"]]]);
    expect(total).toMatchObject({ cantidad: 1, importe: 30 });
    expect(totalDia).toMatchObject({ cantidad: 3, importe: 100 });
  });

  it("solo suma los vuelos de la fecha elegida en Todos y Transferencia", () => {
    const partida = { ...vuelo, id: "f2", number: "JA3183", direction: "DEPARTURE" };
    const otroDia = { ...vuelo, id: "f3", scheduledAt: new Date("2026-12-05T01:05:00-03:00") };
    const entradas = [cobro("a", 100), cobro("b", 200, "TRANSFER"), cobro("c", 300, "TRANSFER"), cobro("d", 50)];
    const traslados = [traslado("a"), traslado("b", partida), traslado("c", otroDia)];
    const todos = agruparPorVuelo(entradas, traslados, [], dia, "");
    expect(todos.filas.map(v => v.id)).toEqual(["f1", "f2"]);
    expect(todos.total.porMedio).toEqual(new Map([["CASH", 100], ["TRANSFER", 200]]));
    const transferencias = agruparPorVuelo(entradas, traslados, [], dia, "TRANSFER");
    expect(transferencias.filas.map(v => v.id)).toEqual(["f2"]);
    expect(transferencias.total.importe).toBe(200);
    expect(transferencias.totalDia).toEqual(todos.total);
  });
});
