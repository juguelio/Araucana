import { describe, expect, it } from "vitest";
import { diasDelServicio, lugarDeJornada, serviciosDeJornada, type EntradaJornada } from "./jornada";

const a = (hora: string, dia = "2026-12-01") => new Date(`${dia}T${hora}:00-03:00`);
const vacia: EntradaJornada = { salidas: [], vuelos: [], viajes: [], chapelco: [], escolares: [] };

describe("lugarDeJornada", () => {
  it("unifica San Martín y el aeropuerto; el resto queda como está", () => {
    expect(lugarDeJornada("San Martín de los Andes")).toBe("San Martín");
    expect(lugarDeJornada("san martin")).toBe("San Martín");
    expect(lugarDeJornada("Aeropuerto Chapelco (CPC)")).toBe("Aeropuerto Chapelco");
    expect(lugarDeJornada("Junín de los Andes")).toBe("Junín");
    expect(lugarDeJornada("Piedra del Águila")).toBe("Piedra del Águila");
    expect(lugarDeJornada("  ")).toBeNull();
  });
});

describe("serviciosDeJornada", () => {
  it("una salida con su nave principal y la sumada; la programada sin pasajeros ni nave no cuenta", () => {
    const servicios = serviciosDeJornada({ ...vacia, salidas: [
      { id: "s1", from: "San Martín de los Andes", to: "Villa Traful", departureAt: a("08:00"), arrivalAt: a("10:00"), pasajeros: 20,
        vehicleId: "v1", driverId: "c1", extra: [{ vehicleId: "v2", driverId: null }] },
      { id: "s2", from: "San Martín de los Andes", to: "Junín de los Andes", departureAt: a("09:00"), arrivalAt: a("10:00"), pasajeros: 0,
        vehicleId: null, driverId: null, extra: [] }
    ] });
    expect(servicios).toHaveLength(1);
    expect(servicios[0]).toMatchObject({ clave: "salida:s1", origen: "San Martín", destino: "Villa Traful", pasajeros: 20,
      unidades: [{ vehicleId: "v1", driverId: "c1" }, { vehicleId: "v2", driverId: null }], asignar: { kind: "RUTA", id: "s1" } });
  });

  it("el privado de aeropuerto es su propio servicio y termina en su última parada", () => {
    const servicios = serviciosDeJornada({ ...vacia, vuelos: [{
      id: "f1", number: "AR1656", direction: "ARRIVAL", ventana: { startsAt: a("12:30"), endsAt: a("15:00") }, pasajeros: 11,
      unidades: [{ vehicleId: "v1", driverId: "c1" }],
      privados: [{ reservationId: "r9", cliente: "Pérez", pasajeros: 8, paradas: ["Hotel Centro", "Piedra del Águila"],
        unidades: [{ vehicleId: "v3", driverId: "c3" }] }]
    }] });
    const vuelo = servicios.find((s) => s.clave === "vuelo:f1"), privado = servicios.find((s) => s.clave === "privado:r9");
    expect(vuelo).toMatchObject({ clave: "vuelo:f1", origen: "Aeropuerto Chapelco", destino: "San Martín", unidades: [{ vehicleId: "v1" }] });
    expect(privado).toMatchObject({ clave: "privado:r9", destino: "Piedra del Águila", pasajeros: 8,
      asignar: { kind: "AEROPUERTO", id: "f1", privateId: "r9" }, unidades: [{ vehicleId: "v3" }] });
  });

  it("un vuelo sin pasajeros ni combis no es un servicio", () => {
    expect(serviciosDeJornada({ ...vacia, vuelos: [{ id: "f2", number: "AR1", direction: "DEPARTURE",
      ventana: { startsAt: a("05:00"), endsAt: a("07:00") }, pasajeros: 0, unidades: [], privados: [] }] })).toEqual([]);
  });

  it("el viaje especial ocupa la ventana de sus naves; sin naves, la de su recorrido", () => {
    const [conNaves, sinNaves] = serviciosDeJornada({ ...vacia, viajes: [
      { id: "t1", cliente: "Estancia", pasajeros: 10, origen: "San Martín de los Andes", destino: "Neuquén", salida: a("08:00"), llegada: a("14:45"),
        primerDia: "2026-12-01", ultimoDia: "2026-12-01",
        asignaciones: [{ vehicleId: "v1", driverId: "c1", startsAt: a("07:30"), endsAt: a("15:10") }] },
      { id: "t2", cliente: "Lago", pasajeros: 12, origen: "San Martín", destino: "Junín", salida: a("15:45"), llegada: a("17:00"),
        primerDia: "2026-12-01", ultimoDia: "2026-12-01", asignaciones: [] }
    ] });
    expect(conNaves).toMatchObject({ desde: +a("07:30"), hasta: +a("15:10"), destino: "Neuquén", unidades: [{ vehicleId: "v1" }] });
    expect(sinNaves).toMatchObject({ desde: +a("15:45"), hasta: +a("17:00"), unidades: [] });
  });

  it("los escolares entran (con o sin horario) y no se inventa de dónde salen", () => {
    const escolares = serviciosDeJornada({ ...vacia, escolares: [
      { id: "e1", dia: "2026-12-01", nombre: "Escuela 86", ventana: { startsAt: a("07:30"), endsAt: a("07:31") }, unidades: [{ vehicleId: "v5", driverId: null }] },
      { id: "e2", dia: "2026-12-01", nombre: "Escuela 111", ventana: null, unidades: [] }
    ] });
    const conTurno = escolares.find((s) => s.clave === "escolar:e1"), sinTurno = escolares.find((s) => s.clave === "escolar:e2");
    expect(conTurno).toMatchObject({ area: "concesiones", origen: null, destino: null, asignar: { kind: "CONCESION", id: "e1" } });
    expect(sinTurno).toMatchObject({ sinHorario: true, unidades: [] });
  });

  it("Chapelco: un servicio por ruta y día, si tiene pasajeros o naves", () => {
    const servicios = serviciosDeJornada({ ...vacia, chapelco: [
      { routeId: "ch", dia: "2026-12-01", pasajeros: 9, unidades: [] },
      { routeId: "ch", dia: "2026-12-02", pasajeros: 0, unidades: [] }
    ] });
    expect(servicios).toEqual([expect.objectContaining({ clave: "chapelco:ch:2026-12-01", asignar: { kind: "CHAPELCO", id: "ch", day: "2026-12-01" } })]);
  });
});

describe("diasDelServicio", () => {
  it("cuenta cada día que toca, en hora argentina", () => {
    expect(diasDelServicio({ desde: +a("23:00"), hasta: +a("02:00", "2026-12-02") })).toEqual(["2026-12-01", "2026-12-02"]);
    expect(diasDelServicio({ desde: +a("08:00"), hasta: +a("10:00", "2026-12-03") })).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(diasDelServicio({ desde: +a("08:00"), hasta: +a("00:00", "2026-12-02") })).toEqual(["2026-12-01"]);
  });
});
