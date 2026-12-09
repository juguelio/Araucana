import { expect, it } from "vitest";
import { calendarMonth } from "@/lib/admin/monthly-calendar";
import { bordesMes, etiquetaDia, semanasMes, tituloMes } from "@/components/service-agenda/calendar";
import { ordenarSalidas, resumenMes } from "./calendar";

it("cuenta una vez cada viaje y cada fecha aunque haya relevos o dos choferes", () => {
  const a = { id: "a", status: "PENDING" };
  const b = { id: "b", status: "CONFIRMED" };
  const resumen = resumenMes([
    ["2026-12-09", [a, b]], ["2026-12-09", [b]], ["2026-12-10", [a]], ["2026-12-11", []]
  ]);
  expect(resumen).toMatchObject({ total: 2, dias: 2 });
  expect(Object.fromEntries(resumen.porEstado)).toEqual({ PENDING: 1, CONFIRMED: 1 });
  expect(resumenMes([])).toMatchObject({ total: 0, dias: 0 });
});

it("completa semanas de lunes a domingo sin sumar una fila vacía ni cambiar las fechas del mes", () => {
  for (const [mes, antes, despues] of [
    ["2026-12", 1, 3], ["2027-02", 0, 0], ["2026-03", 6, 5], ["2024-02", 3, 3]
  ] as const) {
    const { range, days } = calendarMonth(mes, "2026-12-09");
    const borde = bordesMes(range.gte, days);
    expect(borde.antes).toHaveLength(antes);
    expect(borde.despues).toHaveLength(despues);
    expect((borde.antes.length + days.length + borde.despues.length) % 7).toBe(0);
    const semanas = semanasMes(days);
    expect(semanas.every(semana => semana.length === 7)).toBe(true);
    expect(semanas.flat().filter(Boolean)).toEqual(days);
  }
  const diciembre = calendarMonth("2026-12", "2026-12-09");
  expect(bordesMes(diciembre.range.gte, diciembre.days)).toEqual({
    antes: ["2026-11-30"], despues: ["2027-01-01", "2027-01-02", "2027-01-03"]
  });
  expect(tituloMes(diciembre.range.gte)).toBe("Diciembre 2026");
  expect(etiquetaDia("2026-12-09", 1, "viaje", "viajes")).toBe("miércoles, 9 de diciembre de 2026, 1 viaje");
});

it("prioriza las primeras salidas, desempata por cliente y deja para el final los viajes sin horario", () => {
  const cards = [{ hour: "", title: "Club" }, { hour: "17:20", title: "Colegio" },
    { hour: "08:10", title: "Hotel" }, { hour: "08:10", title: "Escuela" }];
  expect(ordenarSalidas(cards).map(t => t.title)).toEqual(["Escuela", "Hotel", "Colegio", "Club"]);
  expect(cards[0].title).toBe("Club");
});
