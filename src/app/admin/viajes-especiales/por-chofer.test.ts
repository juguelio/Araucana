import { expect, it } from "vitest";
import { agruparPorChofer } from "./por-chofer";

const ana = { id: "a", name: " Ana ", email: "ana@example.test" };
const bea = { id: "b", name: null, email: "bea@example.test" };
const fecha = "2026-12-09";
const unidad = (vehicleId: string, driver: typeof ana | typeof bea | null, coDriver: typeof bea | null = null) => ({
  vehicleId, driver, coDriver, startsAt: new Date("2026-12-09T11:00Z"), endsAt: new Date("2026-12-10T03:00Z")
});
const viaje = (id: string, ...assignments: ReturnType<typeof unidad>[]) => ({
  id, assignments, serviceDate: new Date(fecha), endDate: null
});

it("mantiene el orden de los viajes, agrupa por persona y no duplica un viaje con varias naves", () => {
  const viajes = [
    viaje("A", unidad("1", ana, bea), unidad("2", ana), unidad("3", bea, bea)),
    viaje("B"), viaje("C", unidad("4", null), unidad("5", ana)), viaje("D", unidad("6", ana))
  ];
  const grupos = agruparPorChofer(viajes, "");
  expect(grupos.map(g => [g.nombre, g.items.map(t => t.id)])).toEqual([
    ["Sin chofer", ["B", "C"]], ["Ana", ["A", "C", "D"]], [bea.email, ["A"]]
  ]);
  expect(grupos[0].items[1].assignments.map(a => a.vehicleId)).toEqual(["4"]);
  expect(grupos[1].items[0].assignments.map(a => a.vehicleId)).toEqual(["1", "2"]);
  expect(grupos[2].items[0].assignments.map(a => a.vehicleId)).toEqual(["1", "3"]);
  expect(viajes[0].assignments).toHaveLength(3);
});

it("el filtro de nave no mezcla choferes ni unidades de otras naves del mismo viaje", () => {
  const [grupo, otro] = agruparPorChofer([viaje("A", unidad("1", ana), unidad("2", bea))], "2");
  expect(grupo.nombre).toBe(bea.email);
  expect(grupo.items[0].assignments.map(a => a.vehicleId)).toEqual(["2"]);
  expect(otro).toBeUndefined();
  expect(agruparPorChofer([viaje("B", unidad("1", ana))], "2")).toEqual([]);
});

it("distingue la primera fecha sin cubrir de las ocupaciones de cada chofer en hora argentina", () => {
  const relevo = { ...unidad("2", bea), startsAt: new Date("2026-12-12T01:30Z"), endsAt: new Date("2026-12-12T03:00Z") };
  const largo = { ...viaje("A", unidad("1", ana), relevo), endDate: new Date("2026-12-11") };
  const grupos = agruparPorChofer([largo], "");
  expect(grupos.map(g => [g.nombre, g.items[0].fechaAsignacion])).toEqual([
    ["Sin chofer", "2026-12-10"], ["Ana", fecha], [bea.email, "2026-12-11"]
  ]);
  expect(grupos[0].items[0].assignments).toEqual([]);
  expect(agruparPorChofer([largo], "1")).toHaveLength(1);
  expect(agruparPorChofer([], "")).toEqual([]);
});

it("ordena por el día del relevo cuando se elige Fecha, y respeta otros órdenes", () => {
  const relevo = { ...unidad("2", bea), startsAt: new Date("2026-12-11T14:00Z"), endsAt: new Date("2026-12-11T22:00Z") };
  const largo = { ...viaje("A", unidad("1", ana), relevo), endDate: new Date("2026-12-11") };
  const corto = viaje("B", unidad("2", bea));
  const orden = (sentido?: "asc" | "desc") =>
    agruparPorChofer([largo, corto], "2", sentido)[0].items.map(t => t.id);
  expect(orden("asc")).toEqual(["B", "A"]);
  expect(orden("desc")).toEqual(["A", "B"]);
  expect(orden()).toEqual(["A", "B"]);
});

it("en Todos prioriza la asignación de hoy, las próximas y después las anteriores", () => {
  const porDia = (fecha: string) => ({ ...viaje(fecha), serviceDate: new Date(fecha) });
  const fechas = ["2026-12-08", "2027-01-01", "2026-12-10", "2026-12-04", fecha];
  const [grupo] = agruparPorChofer(fechas.map(porDia), "", new Date(fecha));
  expect(grupo.items.map(t => t.fechaAsignacion)).toEqual([fecha, "2026-12-10", "2027-01-01", "2026-12-08", "2026-12-04"]);
});
