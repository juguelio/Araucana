import { describe, expect, it } from "vitest";
import type { ServicioDeJornada, UnidadJornada } from "@/lib/operations/jornada";
import { armarPlan, claveDeTramo, opcionesDeRegreso, proyectarDisponibilidad, validarPropuesta, type ContextoPanel } from "./panel-disponibilidad";

// Los casos de la maqueta del Panel (Codex, 1-dic), sobre servicios de la Jornada. Datos inventados.
const DIA = "2026-12-01";
const a = (hora: string, dia = DIA) => Date.parse(`${dia}T${hora}:00-03:00`);
const servicio = (clave: string, desde: number, hasta: number, origen: string | null, destino: string | null, pasajeros: number,
  unidades: UnidadJornada[] = [], area: ServicioDeJornada["area"] = "especiales"): ServicioDeJornada => ({
  clave, area, titulo: clave, corto: clave, desde, hasta, origen, destino, pasajeros, unidades,
  asignar: { kind: "ESPECIAL", id: clave }, href: "/admin"
});
const ctx: ContextoPanel = {
  naves: [{ id: "128", name: "Sprinter 128", seats: 16 }, { id: "305", name: "Sprinter 305", seats: 13 }, { id: "243", name: "Master 243", seats: 15 }],
  choferes: [{ id: "clara", label: "Clara" }, { id: "noe", label: "Noe" }, { id: "ana", label: "Ana" }],
  traslados: { [claveDeTramo("San Martín", "Neuquén")]: 360, [claveDeTramo("San Martín", "Junín")]: 45 }
};
const clara = [{ vehicleId: "128", driverId: "clara" }];
const ida = servicio("ida-nqn", a("08:00"), a("14:45"), "San Martín", "Neuquén", 11, clara);
const regreso = servicio("regreso-nqn", a("15:45"), a("21:30"), "Neuquén", "San Martín", 10);
const ALAS = 870; // 14:30

const porCubrir = (servicios: ServicioDeJornada[], pendiente = regreso, dia = DIA, aLas = ALAS) =>
  opcionesDeRegreso(armarPlan([pendiente], dia), armarPlan(servicios.concat(pendiente), dia), dia, aLas, ctx);

describe("Disponibilidad por lugar y hora del Panel", () => {
  it("anticipa dónde y cuándo se libera la nave que va a Neuquén y sugiere el regreso con el mismo chofer", () => {
    const disponible = proyectarDisponibilidad(armarPlan([ida, regreso], DIA), DIA, ALAS, ctx).find((d) => d.nave.id === "128");
    expect(disponible).toMatchObject({ destino: "Neuquén", desde: 885, chofer: "clara", activo: true });
    expect(porCubrir([ida])).toMatchObject([{ par: { nave: "128", chofer: "clara" }, turno: { servicio: { clave: "regreso-nqn" } } }]);
  });

  it("la nave que todavía no salió a hacer su viaje también cuenta para después", () => {
    const vuelta = servicio("cerro-sma", a("14:55"), a("17:00"), "Cerro Chapelco", "San Martín", 10, [{ vehicleId: "305", driverId: "noe" }]);
    const tarde = servicio("sma-cerro", a("17:30"), a("18:40"), "San Martín", "Cerro Chapelco", 9);
    expect(porCubrir([vuelta], tarde)).toMatchObject([{ par: { nave: "305", chofer: "noe" }, disponibilidad: { destino: "San Martín", libera: 1020 } }]);
  });

  it("no propone si sale antes de que la nave llegue, si no entran los pasajeros o si no se sabe dónde termina", () => {
    expect(porCubrir([ida], { ...regreso, desde: a("14:00") })).toEqual([]);
    expect(porCubrir([ida], { ...regreso, pasajeros: 17 })).toEqual([]);
    expect(porCubrir([{ ...ida, destino: null }])).toEqual([]);
  });

  it("no propone para el aeropuerto: eso se asigna desde Reservas", () => {
    const regresoAeropuerto = servicio("regreso-aeropuerto", a("15:45"), a("21:30"), "Neuquén", "San Martín", 10, [], "aeropuerto");
    expect(porCubrir([ida], regresoAeropuerto)).toEqual([]);
    // El mismo servicio con area especiales sí se propone: el filtro es por área, no por otra cosa.
    expect(porCubrir([ida], { ...regresoAeropuerto, area: "especiales" })).toHaveLength(1);
    expect(porCubrir([ida], regreso)).toHaveLength(1);
  });

  it("respeta los otros compromisos de la nave y del chofer, aunque sean de otra área", () => {
    const otro = servicio("concesion", a("17:30"), a("18:30"), "San Martín", "San Martín", 0, [{ vehicleId: "243", driverId: "clara" }], "concesiones");
    expect(porCubrir([ida, otro])).toEqual([]);
    const despues = { ...otro, desde: a("21:40"), hasta: a("23:00"), unidades: clara };
    expect(porCubrir([ida, { ...despues, origen: "Neuquén" }])).toEqual([]);
    expect(porCubrir([ida, despues])).toHaveLength(1);
  });

  it("recuerda dónde quedó la nave el día anterior, y la ocupa si el viaje sigue al otro día", () => {
    const siguiente = "2026-12-02";
    const salida = servicio("regreso-nqn", a("11:00", siguiente), a("16:40", siguiente), "Neuquén", "San Martín", 10);
    expect(porCubrir([ida], salida, siguiente, 600)).toHaveLength(1);
    expect(porCubrir([{ ...ida, hasta: a("11:35", siguiente) }], salida, siguiente, 600)).toEqual([]);
  });

  it("sin un tiempo de traslado cargado entre dos lugares no se adivina", () => {
    const desdeZapala = servicio("zapala", a("10:00"), a("13:00"), "Zapala", "San Martín", 5);
    expect(validarPropuesta(armarPlan([desdeZapala], DIA)[0], [], { nave: "243", chofer: "ana" }, ctx))
      .toBe("No hay un tiempo de traslado cargado entre San Martín y Zapala.");
  });
});
