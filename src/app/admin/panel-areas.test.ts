import { describe, expect, it } from "vitest";
import { alternarArea, AREAS_DEL_PANEL, leerAreas, parametrosPanel } from "./panel-datos";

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
