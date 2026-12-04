import { describe, expect, it } from "vitest";
import { serviciosDeJornada } from "@/lib/operations/jornada";
import { comparacion, diaArgentino, leerMes, litrosCada100, mesVecino, navesDelChoferEseDia, nombreDelMes, rangoDelMes, resumir } from "./consumos-del-mes";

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
    expect(litrosCada100(13, 100)).toBe(13);
    expect(litrosCada100(13, null)).toBeNull();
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
});
