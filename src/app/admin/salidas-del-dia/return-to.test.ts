import { describe, expect, it } from "vitest";
import { boardHref } from "./return-to";

const con = (fleetReturn: string) => { const form = new FormData(); form.set("fleetReturn", fleetReturn); return form; };

describe("boardHref", () => {
  it("vuelve al Panel con el aviso, con su vista y filtros", () => {
    expect(boardHref("2026-12-01", "Nave sumada al viaje.", con("/admin?vista=dia&date=2026-12-01&area=especiales")))
      .toBe("/admin?vista=dia&date=2026-12-01&area=especiales&notice=Nave+sumada+al+viaje.");
    expect(boardHref("2026-12-01", "Listo.", con("/admin"))).toBe("/admin?notice=Listo.");
  });

  it.each(["semana?semana=2026-12-07", "mes?mes=2026-12"])("conserva la agrupación y los filtros de Viajes especiales en %s", route => {
    const target = "/admin/viajes-especiales/" + route + "&vista=chofer&q=Club&estado=PENDING";
    expect(boardHref("2026-12-09", "Nave sumada al viaje.", con(target)))
      .toBe(target + "&notice=Nave+sumada+al+viaje.");
    expect(boardHref("2026-12-09", "Listo.", con("/admin/viajes-especiales/" + route.split("?")[0] + "/datos")))
      .toBe("/admin/salidas-del-dia?date=2026-12-09&notice=Listo.");
  });

  it("conserva el mes y la terminal de Boletería y rechaza subrutas ajenas a la vista", () => {
    const target = "/admin/servicio-publico/mes?mes=2026-12&terminal=sma&agrupar=chofer";
    expect(boardHref("2026-12-09", "Listo.", con(target))).toBe(target + "&ok=Listo.");
    expect(boardHref("2026-12-09", "Listo.", con("/admin/servicio-publico/mes/datos")))
      .toBe("/admin/salidas-del-dia?date=2026-12-09&notice=Listo.");
  });

  it("vuelve a Aeropuerto por chofer al guardar una nave en Día o Mes", () => {
    for (const path of ["/admin/aeropuerto?date=2031-04-09", "/admin/aeropuerto/rutas?mes=2031-04"]) {
      const target = path + "&agrupar=chofer";
      expect(boardHref("2031-04-09", "Listo.", con(target))).toBe(target + "&notice=Listo.");
    }
  });

  it("no acepta otra pantalla parecida ni una dirección de afuera", () => {
    expect(boardHref("2026-12-01", "Listo.", con("/adminx"))).toBe("/admin/salidas-del-dia?date=2026-12-01&notice=Listo.");
    expect(boardHref("2026-12-01", "Listo.", con("//evil.example/admin"))).toBe("/admin/salidas-del-dia?date=2026-12-01&notice=Listo.");
  });
});
