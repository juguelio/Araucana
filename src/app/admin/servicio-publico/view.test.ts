import { describe, expect, it } from "vitest";
import { base, publicFilters, publicHref } from "./view";

describe("navegación en Boletería", () => {
  it("abre todas las fechas y descarta filtros inválidos", () => {
    expect(publicHref(publicFilters({}))).toBe(base);
    expect(publicHref(publicFilters({
      vista: "inventada", estado: "constructor", agrupar: "nave", terminal: "otra",
      fecha: "2026-02-30", pagina: "-1", q: ["a", "b"]
    }))).toBe(base);
  });

  it("el mes conserva la agrupación, búsqueda, terminal y estado sin limitarse al período del listado", () => {
    const filters = publicFilters({
      vista: "pasados", pagina: "3", fecha: "2026-12-01", terminal: "sma",
      agrupar: "chofer", q: "  Villa Traful  ", estado: "sin-asignar"
    });
    expect(publicHref(filters, {}, "2026-12")).toBe(
      base + "/mes?terminal=sma&agrupar=chofer&q=Villa+Traful&estado=sin-asignar&mes=2026-12"
    );
  });

  it("interpreta enlaces anteriores con día o semana", () => {
    expect(publicHref(publicFilters({ vista: "dia" }))).toBe(base + "?vista=hoy");
    expect(publicHref(publicFilters({ vista: "dia", fecha: "2026-12-01" }))).toBe(base + "?fecha=2026-12-01");
    expect(publicHref(publicFilters({ semana: "2026-12-07", terminal: "vla" }))).toBe(base + "?referencia=2026-12-07&terminal=vla");
  });
});
