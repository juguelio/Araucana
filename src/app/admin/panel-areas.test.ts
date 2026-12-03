import { describe, expect, it } from "vitest";
import { alternarArea, AREAS_DEL_PANEL, areasPorDefecto, leerAreas, parametrosPanel } from "./panel-datos";

describe("selección de servicios del Panel", () => {
  it("abre enlaces de una sola área y combina sin duplicados", () => {
    expect(leerAreas("rutas")).toEqual(["rutas"]);
    expect(leerAreas(["rutas,rutas", "especiales", "desconocida"])).toEqual(["rutas", "especiales"]);
    expect(alternarArea(["especiales"], "rutas")).toEqual(["rutas", "especiales"]);
  });
  it("al quitar el último o elegir todas vuelve a la vista general", () => {
    expect(alternarArea(["rutas"], "rutas")).toEqual([]);
    expect(leerAreas(AREAS_DEL_PANEL)).toEqual([]);
  });
  it("conserva selección, recurso y búsqueda en los tres períodos", () => {
    for (const vista of ["dia", "semana", "mes"] as const) {
      const p = parametrosPanel("2026-12-03", vista, ["aeropuerto", "especiales"], "choferes", "128");
      expect(leerAreas(p.get("area")!)).toEqual(["aeropuerto", "especiales"]);
      expect(p.get("q")).toBe("128");
      expect(p.get("recursos")).toBe("choferes");
    }
  });
});

describe("área con la que abre el Panel", () => {
  it("abre en Aeropuerto, que es la que se mueve sola cuando el vuelo se atrasa", () => {
    expect(areasPorDefecto()).toEqual(["aeropuerto"]);
  });

  it("«todas las áreas» sigue siendo lo que devuelve leerAreas sin filtro", () => {
    expect(leerAreas("")).toEqual([]);
    expect(leerAreas("todos")).toEqual([]);
    expect(leerAreas("todas")).toEqual([]);
  });

  it("el botón «Todos» viaja en la URL, si no el default lo pisa (regresión 3-dic)", () => {
    expect(parametrosPanel("2026-12-03", "dia", []).get("area")).toBe("todos");
    expect(parametrosPanel("2026-12-03", "dia", ["aeropuerto"]).get("area")).toBe("aeropuerto");
    expect(parametrosPanel("2026-12-03", "dia", undefined).get("area")).toBeNull();
  });
});
