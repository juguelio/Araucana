import { describe, expect, it } from "vitest";
import { concesiones, type ServicioDeConcesion } from "./concesiones";

/** Un servicio de Concesiones con lo mínimo que mira el cálculo. */
function servicio(cambios: Partial<ServicioDeConcesion> & { id: string; serviceDate: Date }): ServicioDeConcesion {
  return {
    kind: "escuela",
    routeName: "Escuela 123",
    shift: "07:30",
    driverId: "u1",
    vehicleId: "v1",
    driver: { name: "Quique", email: "quique@araucana.local" },
    vehicle: { name: "Nave 3" },
    ...cambios
  };
}

describe("concesiones", () => {
  it("agrupa por recorrido y cuenta servicios y días distintos", () => {
    const filas = concesiones([
      servicio({ id: "a", serviceDate: new Date("2026-12-01T00:00:00Z") }),
      servicio({ id: "b", serviceDate: new Date("2026-12-01T00:00:00Z"), shift: "13:00" }),
      servicio({ id: "c", serviceDate: new Date("2026-12-02T00:00:00Z") })
    ]);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ recorrido: "Escuela 123", tipo: "Escolar", servicios: 3, dias: 2, sinAsignar: 0 });
    expect(filas[0].turnos).toEqual(["07:30", "13:00"]);
  });

  it("una concesión de un solo servicio también entra: el contrato existe igual", () => {
    const filas = concesiones([servicio({ id: "a", serviceDate: new Date("2026-12-01T00:00:00Z") })]);
    expect(filas).toHaveLength(1);
  });

  it("el chofer y la nave son los que más veces aparecieron", () => {
    const filas = concesiones([
      servicio({ id: "a", serviceDate: new Date("2026-12-01T00:00:00Z") }),
      servicio({ id: "b", serviceDate: new Date("2026-12-02T00:00:00Z") }),
      servicio({ id: "c", serviceDate: new Date("2026-12-03T00:00:00Z"), driverId: "u2", driver: { name: "Marta", email: "marta@araucana.local" }, vehicle: { name: "Nave 1" } })
    ]);
    expect(filas[0].chofer).toBe("Quique");
    expect(filas[0].nave).toBe("Nave 3");
  });

  it("cuenta los servicios sin nave o sin chofer", () => {
    const filas = concesiones([
      servicio({ id: "a", serviceDate: new Date("2026-12-01T00:00:00Z") }),
      servicio({ id: "b", serviceDate: new Date("2026-12-02T00:00:00Z"), driverId: null, driver: null }),
      servicio({ id: "c", serviceDate: new Date("2026-12-03T00:00:00Z"), vehicleId: null, vehicle: null })
    ]);
    expect(filas[0].sinAsignar).toBe(2);
  });

  it("el mismo nombre con otro tipo es otra concesión", () => {
    const filas = concesiones([
      servicio({ id: "a", serviceDate: new Date("2026-12-01T00:00:00Z") }),
      servicio({ id: "b", serviceDate: new Date("2026-12-01T00:00:00Z"), kind: "personal-aeropuerto" })
    ]);
    expect(filas.map((fila) => fila.tipo).sort()).toEqual(["Escolar", "Personal aeropuerto"]);
  });

  it("mayúsculas y espacios de más no separan la misma concesión", () => {
    const filas = concesiones([
      servicio({ id: "a", serviceDate: new Date("2026-12-01T00:00:00Z"), routeName: "  escuela   123 " }),
      servicio({ id: "b", serviceDate: new Date("2026-12-02T00:00:00Z"), routeName: "Escuela 123" })
    ]);
    expect(filas).toHaveLength(1);
    expect(filas[0].servicios).toBe(2);
  });

  it("ordena por cantidad de servicios y después por nombre", () => {
    const filas = concesiones([
      servicio({ id: "a", serviceDate: new Date("2026-12-01T00:00:00Z"), routeName: "Zeta" }),
      servicio({ id: "b", serviceDate: new Date("2026-12-02T00:00:00Z"), routeName: "Alfa" }),
      servicio({ id: "c", serviceDate: new Date("2026-12-02T00:00:00Z"), routeName: "Alfa" })
    ]);
    expect(filas.map((fila) => fila.recorrido)).toEqual(["Alfa", "Zeta"]);
  });
});
