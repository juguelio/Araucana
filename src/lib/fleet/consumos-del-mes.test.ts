import { describe, expect, it } from "vitest";
import { serviciosDeJornada } from "@/lib/operations/jornada";
import { comparacion, consumosCada100, diaArgentino, leerMes, mesVecino, navesDelChoferEseDia, nombreDelMes, rangoDelMes, resumir } from "./consumos-del-mes";

describe("Consumos del mes", () => {
  it("lee el mes de la URL y calcula sus vecinos y su rango argentino", () => {
    expect(leerMes("2026-11")).toBe("2026-11");
    expect(leerMes("2026-13")).toBeNull();
    expect(leerMes(undefined)).toBeNull();
    expect(mesVecino("2026-12", 1)).toBe("2027-01");
    expect(mesVecino("2026-01", -1)).toBe("2025-12");
    const { desde, hasta } = rangoDelMes("2026-11");
    expect(desde.toISOString()).toBe("2026-11-01T03:00:00.000Z");
    expect(hasta.toISOString()).toBe("2026-12-01T03:00:00.000Z");
    expect(nombreDelMes("2026-11")).toBe("noviembre de 2026");
  });

  it("la carga del último día a la noche es de ese día en Argentina", () => {
    expect(diaArgentino(new Date("2026-12-01T01:30:00Z"))).toBe("2026-11-30");
  });

  it("resume litros, importe y precio promedio, y compara con el mes anterior", () => {
    const r = resumir([{ liters: 50, amountArs: 75_000 }, { liters: { toString: () => "30" }, amountArs: { toString: () => "45000" } }]);
    expect(r).toEqual({ cargas: 2, litros: 80, importe: 120_000, precioPorLitro: 1500 });
    expect(resumir([]).precioPorLitro).toBeNull();
    expect(comparacion(112, 100, "2026-10")).toBe("+12 % vs. octubre");
    expect(comparacion(90, 100, "2026-10")).toBe("−10 % vs. octubre");
    expect(comparacion(100, 0, "2026-10")).toBeNull();
  });

  it("dice qué naves manejó el chofer ese día, y ninguna otro día", () => {
    const dia = "2026-11-18";
    const f = (h: number) => new Date(Date.parse(`${dia}T00:00:00-03:00`) + h * 3_600_000);
    const viaje = (id: string, asignaciones: Array<[string, string]>) => ({ id, cliente: id, pasajeros: 5, origen: "San Martín", destino: "Neuquén",
      salida: f(8), llegada: f(12), primerDia: dia, ultimoDia: dia,
      asignaciones: asignaciones.map(([vehicleId, driverId]) => ({ vehicleId, driverId, startsAt: f(8), endsAt: f(12) })) });
    const servicios = serviciosDeJornada({ salidas: [], vuelos: [], chapelco: [], escolares: [],
      viajes: [viaje("a", [["n1", "c1"]]), viaje("b", [["n2", "c2"]]), viaje("c", [["n3", "c2"]])] });
    expect(navesDelChoferEseDia(servicios, "c1", dia)).toEqual(["n1"]);
    expect(navesDelChoferEseDia(servicios, "c2", dia).sort()).toEqual(["n2", "n3"]);
    expect(navesDelChoferEseDia(servicios, "c9", dia)).toEqual([]);
    expect(navesDelChoferEseDia(servicios, "c1", "2026-11-19")).toEqual([]);
  });

  it("en un viaje de varios días, el chofer sólo maneja la nave de su turno", () => {
    // Viaje 18–19: la misma persona va con la n1 el primer día y con la n2 el segundo (relevo de nave).
    const en = (dia: string, h: number) => new Date(Date.parse(`${dia}T00:00:00-03:00`) + h * 3_600_000);
    const largo = {
      id: "largo", cliente: "Contingente", pasajeros: 5, origen: "San Martín", destino: "Bariloche",
      salida: en("2026-11-18", 8), llegada: en("2026-11-19", 18), primerDia: "2026-11-18", ultimoDia: "2026-11-19",
      asignaciones: [
        { vehicleId: "n1", driverId: "c1", startsAt: en("2026-11-18", 8), endsAt: en("2026-11-18", 20) },
        { vehicleId: "n2", driverId: "c1", startsAt: en("2026-11-19", 8), endsAt: en("2026-11-19", 18) }
      ]
    };
    const servicios = serviciosDeJornada({ salidas: [], vuelos: [], chapelco: [], escolares: [], viajes: [largo] });
    expect(navesDelChoferEseDia(servicios, "c1", "2026-11-18")).toEqual(["n1"]);
    expect(navesDelChoferEseDia(servicios, "c1", "2026-11-19")).toEqual(["n2"]);
  });

  it("los litros cada 100 km se miden entre cargas, no con todo el litro del mes", () => {
    const carga = (dia: string, liters: number, odometerKm: number | null) =>
      ({ vehicleId: "v1", plate: "AA724ZR", occurredAt: new Date(`${dia}T15:00:00Z`), liters, odometerKm });
    // Tres cargas de 50 L cada 500 km: se consumen 100 L en 1.000 km = 10 L/100. Con litros del mes ÷ km
    // daría 15, porque suma la primera carga, que se gastó antes del tramo medido.
    const cada100 = consumosCada100([carga("2026-11-01", 50, 10_000), carga("2026-11-10", 50, 10_500), carga("2026-11-20", 50, 11_000)]);
    expect(cada100.get("v1")).toBe(10);

    // Una lectura basura del playero (`1000` en una unidad de 10.000 km) no entra en la serie ni infla el consumo.
    const conBasura = consumosCada100([carga("2026-11-01", 50, 10_000), carga("2026-11-05", 10, 1_000), carga("2026-11-10", 50, 10_500), carga("2026-11-20", 50, 11_000)]);
    expect(conBasura.get("v1")).toBe(10);

    // Sin tres lecturas encadenadas no hay dato: no se inventa un consumo.
    expect(consumosCada100([carga("2026-11-01", 50, 10_000), carga("2026-11-10", 50, 10_500)]).get("v1")).toBeUndefined();
  });

  it("con el km de la nave al cierre del mes, tres km mal tipeados que crecen no dan un consumo", () => {
    const carga = (dia: string, odometerKm: number) => ({ vehicleId: "v1", plate: "AA1", occurredAt: new Date(`${dia}T15:00:00Z`), liters: 40, odometerKm });
    const basura = [carga("2026-11-02", 1), carga("2026-11-09", 1_000), carga("2026-11-16", 2_000)];
    expect(consumosCada100(basura).get("v1")).toBe(4);
    expect(consumosCada100(basura, new Map([["v1", 158_000]])).get("v1")).toBeUndefined();
  });
});
