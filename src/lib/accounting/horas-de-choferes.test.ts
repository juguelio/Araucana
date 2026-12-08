import { describe, expect, it } from "vitest";
import type { ServicioDeJornada } from "@/lib/operations/jornada";
import {
  CONFIG_HORAS_POR_DEFECTO, horasDeChoferes, horasPorDia, leerConfigHorasExtras, plataDeExtras, tramosDeChoferes,
  type ConfigHorasExtras
} from "./horas-de-choferes";

// Hora argentina (UTC−3) a milisegundos.
const ar = (fechaHora: string) => Date.parse(`${fechaHora}:00-03:00`);

function servicio(parcial: Partial<ServicioDeJornada> & Pick<ServicioDeJornada, "clave" | "area" | "desde" | "hasta">): ServicioDeJornada {
  return {
    titulo: parcial.clave, corto: parcial.clave, origen: null, destino: null, pasajeros: 10, unidades: [],
    asignar: { kind: "RUTA", id: parcial.clave }, href: "/", ...parcial
  } as ServicioDeJornada;
}

const config = (cambios: Partial<ConfigHorasExtras> = {}): ConfigHorasExtras => ({ ...CONFIG_HORAS_POR_DEFECTO, ...cambios });

// Viaje especial a Bariloche: sale el 10/11 a las 7, vuelve el 12/11 a las 19. Dos choferes en la misma nave.
const bariloche = servicio({
  clave: "viaje:bari", area: "especiales", titulo: "Bariloche", desde: ar("2026-11-10T07:00"), hasta: ar("2026-11-12T19:00"),
  unidades: [{ vehicleId: "n1", driverId: "ana", coDriverId: "beto" }],
  turnosDeNave: [{ vehicleId: "n1", driverId: "ana", coDriverId: "beto", desde: ar("2026-11-10T07:00"), hasta: ar("2026-11-12T19:00") }]
});

describe("tramosDeChoferes", () => {
  it("en un viaje especial cuentan el chofer y el segundo chofer, con la ventana de su turno", () => {
    const tramos = tramosDeChoferes([bariloche]);
    expect(tramos.map((t) => [t.driverId, t.largo])).toEqual([["ana", true], ["beto", true]]);
  });

  it("un relevo cuenta sólo su turno, no el viaje entero", () => {
    const conRelevo = servicio({
      clave: "viaje:relevo", area: "especiales", desde: ar("2026-11-10T07:00"), hasta: ar("2026-11-10T23:00"),
      unidades: [{ vehicleId: "n1", driverId: "ana" }, { vehicleId: "n2", driverId: "carlos" }],
      turnosDeNave: [
        { vehicleId: "n1", driverId: "ana", desde: ar("2026-11-10T07:00"), hasta: ar("2026-11-10T15:00") },
        { vehicleId: "n2", driverId: "carlos", desde: ar("2026-11-10T15:00"), hasta: ar("2026-11-10T23:00") }
      ]
    });
    const horas = horasDeChoferes([conRelevo], config(), "2026-11-01", "2026-11-30");
    expect(horas.map((h) => [h.driverId, h.horas])).toEqual([["ana", 8], ["carlos", 8]]);
  });

  it("toma todos los servicios: público, aeropuerto, Chapelco (estimado) y concesión sin horario", () => {
    const tramos = tramosDeChoferes([
      servicio({ clave: "salida:1", area: "rutas", desde: ar("2026-11-03T06:00"), hasta: ar("2026-11-03T10:00"), unidades: [{ vehicleId: "n1", driverId: "ana" }] }),
      servicio({ clave: "vuelo:1", area: "aeropuerto", desde: ar("2026-11-03T12:00"), hasta: ar("2026-11-03T13:30"), unidades: [{ vehicleId: "n1", driverId: "ana" }] }),
      servicio({ clave: "chapelco:r:2026-11-04", area: "chapelco", desde: ar("2026-11-04T08:00"), hasta: ar("2026-11-04T18:00"), unidades: [{ vehicleId: "n1", driverId: "ana" }] }),
      servicio({ clave: "escolar:1", area: "concesiones", desde: ar("2026-11-05T00:00"), hasta: ar("2026-11-05T00:00"), sinHorario: true, unidades: [{ vehicleId: "n1", driverId: "ana" }] })
    ]);
    expect(tramos.map((t) => [t.area, t.estimado, t.sinHorario])).toEqual([
      ["rutas", false, false], ["aeropuerto", false, false], ["chapelco", true, false], ["concesiones", false, true]
    ]);
  });

  it("un servicio sin chofer no genera tramos", () => {
    expect(tramosDeChoferes([servicio({ clave: "salida:2", area: "rutas", desde: 0, hasta: HORA, unidades: [{ vehicleId: "n1", driverId: null }] })])).toEqual([]);
  });
});

const HORA = 3_600_000;

describe("horasPorDia: extras por encima de 8 h por día", () => {
  it("un día de 10 h son 2 h extras; uno de 6 h, ninguna", () => {
    const tramos = tramosDeChoferes([
      servicio({ clave: "salida:a", area: "rutas", desde: ar("2026-11-03T06:00"), hasta: ar("2026-11-03T16:00"), unidades: [{ vehicleId: "n1", driverId: "ana" }] }),
      servicio({ clave: "salida:b", area: "rutas", desde: ar("2026-11-04T06:00"), hasta: ar("2026-11-04T12:00"), unidades: [{ vehicleId: "n1", driverId: "ana" }] })
    ]);
    expect(horasPorDia(tramos, config(), "2026-11-01", "2026-11-30").map((d) => [d.dia, d.horas, d.extras]))
      .toEqual([["2026-11-03", 10, 2], ["2026-11-04", 6, 0]]);
  });

  it("dos servicios superpuestos no suman dos veces", () => {
    const tramos = tramosDeChoferes([
      servicio({ clave: "salida:a", area: "rutas", desde: ar("2026-11-03T06:00"), hasta: ar("2026-11-03T12:00"), unidades: [{ vehicleId: "n1", driverId: "ana" }] }),
      servicio({ clave: "vuelo:a", area: "aeropuerto", desde: ar("2026-11-03T10:00"), hasta: ar("2026-11-03T14:00"), unidades: [{ vehicleId: "n2", driverId: "ana" }] })
    ]);
    expect(horasPorDia(tramos, config(), "2026-11-01", "2026-11-30")[0].horas).toBe(8);
  });

  it("un servicio que cruza la medianoche se parte entre los dos días", () => {
    const tramos = tramosDeChoferes([
      servicio({ clave: "salida:noche", area: "rutas", desde: ar("2026-11-03T20:00"), hasta: ar("2026-11-04T02:00"), unidades: [{ vehicleId: "n1", driverId: "ana" }] })
    ]);
    expect(horasPorDia(tramos, config(), "2026-11-01", "2026-11-30").map((d) => [d.dia, d.horas])).toEqual([["2026-11-03", 4], ["2026-11-04", 2]]);
  });

  it("Chapelco y la concesión sin horario quedan marcados", () => {
    const tramos = tramosDeChoferes([
      servicio({ clave: "chapelco:r:2026-11-04", area: "chapelco", desde: ar("2026-11-04T08:00"), hasta: ar("2026-11-04T18:00"), unidades: [{ vehicleId: "n1", driverId: "ana" }] }),
      servicio({ clave: "escolar:1", area: "concesiones", desde: ar("2026-11-05T00:00"), hasta: ar("2026-11-05T00:00"), sinHorario: true, unidades: [{ vehicleId: "n1", driverId: "ana" }] })
    ]);
    expect(horasPorDia(tramos, config(), "2026-11-01", "2026-11-30").map((d) => [d.dia, d.horas, d.estimado, d.sinHorario]))
      .toEqual([["2026-11-04", 10, true, false], ["2026-11-05", 0, false, true]]);
  });

  it("respeta el rango: un viaje que empieza el mes anterior cuenta sólo sus días del mes", () => {
    const tramos = tramosDeChoferes([servicio({
      clave: "viaje:fin", area: "especiales", desde: ar("2026-10-31T10:00"), hasta: ar("2026-11-01T12:00"),
      unidades: [{ vehicleId: "n1", driverId: "ana" }]
    })]);
    expect(horasPorDia(tramos, config(), "2026-11-01", "2026-11-30").map((d) => [d.dia, d.horas])).toEqual([["2026-11-01", 12]]);
  });
});

describe("el criterio de los viajes largos es configurable", () => {
  it("de punta a punta (o sin definir): cada hora del viaje suma, noche incluida", () => {
    for (const criterio of [null, { modo: "punta-a-punta" as const }]) {
      const dias = horasPorDia(tramosDeChoferes([bariloche]).filter((t) => t.driverId === "ana"), config({ criterio }), "2026-11-01", "2026-11-30");
      expect(dias.map((d) => [d.dia, d.horas, d.extras, d.largo])).toEqual([
        ["2026-11-10", 17, 9, true], ["2026-11-11", 24, 16, true], ["2026-11-12", 19, 11, true]
      ]);
    }
  });

  it("con tope diario de 12 h, la parte larga suma como máximo 12 h por día", () => {
    const dias = horasPorDia(tramosDeChoferes([bariloche]).filter((t) => t.driverId === "ana"),
      config({ criterio: { modo: "tope-diario", topeHoras: 12 } }), "2026-11-01", "2026-11-30");
    expect(dias.map((d) => [d.dia, d.horas, d.extras])).toEqual([["2026-11-10", 12, 4], ["2026-11-11", 12, 4], ["2026-11-12", 12, 4]]);
  });

  it("el tope no recorta un servicio corto del mismo día", () => {
    const tramos = tramosDeChoferes([
      bariloche,
      servicio({ clave: "vuelo:x", area: "aeropuerto", desde: ar("2026-11-09T20:00"), hasta: ar("2026-11-09T22:00"), unidades: [{ vehicleId: "n2", driverId: "ana" }] })
    ]).filter((t) => t.driverId === "ana");
    const dias = horasPorDia(tramos, config({ criterio: { modo: "tope-diario", topeHoras: 10 } }), "2026-11-09", "2026-11-10");
    expect(dias.map((d) => [d.dia, d.horas])).toEqual([["2026-11-09", 2], ["2026-11-10", 10]]);
  });

  it("los dos choferes del viaje cuentan las mismas horas", () => {
    const resumen = horasDeChoferes([bariloche], config(), "2026-11-01", "2026-11-30");
    expect(resumen.map((r) => [r.driverId, r.dias, r.servicios, r.horas, r.extras, r.diasConExtras])).toEqual([
      ["ana", 3, 1, 60, 36, 3], ["beto", 3, 1, 60, 36, 3]
    ]);
  });
});

describe("plataDeExtras: sólo con el valor hora y el recargo cargados", () => {
  it("sueldo $1.200.000, divisor 200, recargo 50 %: 2 h extras = $18.000", () => {
    expect(plataDeExtras(2, 120_000_000, { divisorMensual: 200, recargoPct: 50 })).toBe(1_800_000);
  });

  it("sin divisor, sin recargo o sin sueldo, no hay plata", () => {
    expect(plataDeExtras(2, 120_000_000, { divisorMensual: null, recargoPct: 50 })).toBeNull();
    expect(plataDeExtras(2, 120_000_000, { divisorMensual: 200, recargoPct: null })).toBeNull();
    expect(plataDeExtras(2, null, { divisorMensual: 200, recargoPct: 50 })).toBeNull();
  });

  it("recargo 0 % es válido: la hora extra vale una hora", () => {
    expect(plataDeExtras(1, 20_000_000, { divisorMensual: 200, recargoPct: 0 })).toBe(100_000);
  });
});

describe("leerConfigHorasExtras", () => {
  it("sin nada guardado: criterio sin definir, 8 h y sin plata", () => {
    expect(leerConfigHorasExtras(null)).toEqual({ criterio: null, umbralDiario: 8, divisorMensual: null, recargoPct: null });
  });

  it("lee lo guardado y descarta valores fuera de rango o mal escritos", () => {
    expect(leerConfigHorasExtras(JSON.stringify({ criterio: { modo: "tope-diario", topeHoras: 12 }, umbralDiario: 9, divisorMensual: 200, recargoPct: 50 })))
      .toEqual({ criterio: { modo: "tope-diario", topeHoras: 12 }, umbralDiario: 9, divisorMensual: 200, recargoPct: 50 });
    expect(leerConfigHorasExtras(JSON.stringify({ criterio: { modo: "tope-diario", topeHoras: 40 }, umbralDiario: -1, divisorMensual: "200", recargoPct: 999 })))
      .toEqual({ criterio: null, umbralDiario: 8, divisorMensual: null, recargoPct: null });
    expect(leerConfigHorasExtras("{no es json")).toEqual(CONFIG_HORAS_POR_DEFECTO);
  });
});
