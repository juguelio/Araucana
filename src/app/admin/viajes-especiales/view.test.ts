import { expect, it } from "vitest";
import { enlacesDeVista, listadoHref, porChofer, specialTripsPath as base } from "./view";

const fecha = "2026-12-09";
const query = (href: string) => Object.fromEntries(new URL(href, "http://localhost").searchParams);

it("entra a Todos por día sin recortar el listado a una semana o mes", () => {
  const links = enlacesDeVista("listado", {}, fecha);
  expect(links.listado).toBe(base);
  expect(links.porDia).toBe(base);
  expect(links.porChofer).toBe(base + "?agrupar=chofer");
  expect(links.mes).toBe(base + "/mes?mes=2026-12&fecha=2026-12-09");
  expect(porChofer({})).toBe(false);
});

it("al agrupar mantiene filtros, orden, pedido y página sin confundir la vista rápida con el chofer", () => {
  const params = { vista: "pendientes", q: "Villa Traful", estado: "PENDING", nave: "v1", mes: "2026-12", orden: "cliente", dir: "asc", pagina: "2", pedido: "web" };
  const links = enlacesDeVista("listado", { ...params, notice: "Guardado" }, fecha);
  expect(query(links.porChofer)).toEqual({ ...params, agrupar: "chofer" });
  expect(query(enlacesDeVista("listado", query(links.porChofer), fecha).porDia)).toEqual(params);
  expect(query(listadoHref({ agrupar: "chofer" }, { vista: "proximos" }))).toEqual({ vista: "proximos", agrupar: "chofer" });
});

it("los enlaces semanales anteriores llegan al listado, con la agrupación y los filtros originales", () => {
  const anterior = { vista: "chofer", semana: "2026-12-07", estado: "PENDING", q: "Grupo & Club" };
  const href = listadoHref(anterior);
  expect(href.split("?")[0]).toBe(base);
  expect(query(href)).toEqual({ agrupar: "chofer", semana: anterior.semana, estado: anterior.estado, q: anterior.q });
  expect(enlacesDeVista("listado", { vista: "chofer" }, fecha).porDia).toBe(base);
});

it("el mes y el listado comparten búsqueda, nave, estado y agrupación sin imponer el mes al volver", () => {
  const filtros = { estado: "CONFIRMED", q: "Club", nave: "12" };
  const mes = enlacesDeVista("listado", { ...filtros, agrupar: "chofer", pagina: "3" }, fecha).mes;
  expect(query(mes)).toEqual({ ...filtros, vista: "chofer", mes: "2026-12", fecha });
  const links = enlacesDeVista("mes", query(mes), fecha);
  expect(query(links.porDia)).toEqual({ ...filtros, mes: "2026-12", fecha });
  expect(query(links.listado)).toEqual({ ...filtros, agrupar: "chofer" });
});
