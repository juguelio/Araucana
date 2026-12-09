import { describe, expect, it } from "vitest";
import { agruparPorMes, condicionVista, etiquetaFecha, etiquetaGrupo, etiquetaRelativa, etiquetaMes, mesesConViajes, rangoMes, tonoFila, vistaDe } from "./listado";

const dia = (iso: string) => new Date(iso + "T00:00:00Z");
const hoy = dia("2026-11-10");

describe("listado de viajes especiales", () => {
  it("abre «Todos» por defecto y con cualquier vista desconocida", () => {
    expect(vistaDe("")).toBe("todos");
    expect(vistaDe("hack")).toBe("todos");
    expect(vistaDe("sinNave")).toBe("sinNave");
  });

  it("las vistas que miran al futuro ordenan ascendente y las de historial descendente", () => {
    const noTerminado = { OR: [{ serviceDate: { gte: hoy } }, { endDate: { gte: hoy } }] };
    expect(condicionVista("proximos", hoy)).toEqual({ where: { AND: [noTerminado, { status: { not: "CANCELLED" } }] }, orden: "asc" });
    expect(condicionVista("semana", hoy).where).toEqual({ serviceDate: { lt: dia("2026-11-17") }, OR: [{ serviceDate: { gte: hoy } }, { endDate: { gte: hoy } }] });
    expect(condicionVista("hoy", hoy).where).toEqual({ serviceDate: { lte: hoy }, OR: [{ serviceDate: hoy }, { endDate: { gte: hoy } }] });
    expect(condicionVista("sinNave", hoy).where).toEqual({ AND: [noTerminado, { status: "CONFIRMED", assignments: { none: {} } }] });
    expect(condicionVista("realizados", hoy).orden).toBe("desc");
    expect(condicionVista("todos", hoy)).toEqual({ where: {}, orden: "asc" });
  });

  it("Pasados incluye cualquier estado y requiere que la salida y el regreso sean anteriores a hoy", () => {
    expect(condicionVista(vistaDe("pasados"), hoy)).toEqual({
      where: { serviceDate: { lt: hoy }, OR: [{ endDate: null }, { endDate: { lt: hoy } }] },
      orden: "desc"
    });
  });

  it("formatea las fechas en castellano y suma el año sólo cuando no es el actual", () => {
    expect(etiquetaFecha(dia("2026-11-14"), hoy)).toBe("sáb 14 nov");
    expect(etiquetaFecha(dia("2027-03-18"), hoy)).toBe("jue 18 mar 2027");
    expect(etiquetaRelativa(hoy, hoy)).toBe("Hoy");
    expect(etiquetaRelativa(dia("2026-11-11"), hoy)).toBe("Mañana");
    expect(etiquetaRelativa(dia("2026-11-09"), hoy)).toBe("Ayer");
    expect(etiquetaRelativa(dia("2026-11-20"), hoy)).toBe("");
    expect(etiquetaGrupo(dia("2027-01-01"))).toBe("enero de 2027");
    expect(etiquetaMes("2026-11")).toBe("nov 2026");
  });

  it("cuenta los viajes por mes en orden cronológico y arma el rango del mes", () => {
    // Llega agrupado por la base: dos viajes el 14-nov, uno el 21-nov y uno el 1-dic.
    const meses = mesesConViajes([
      { serviceDate: dia("2026-12-01"), count: 1 },
      { serviceDate: dia("2026-11-14"), count: 2 },
      { serviceDate: dia("2027-01-03"), count: 1 }
    ]);
    expect(meses.map((m) => [m.clave, m.count])).toEqual([["2026-11", 2], ["2026-12", 1], ["2027-01", 1]]);
    expect(mesesConViajes([])).toEqual([]);
    expect(rangoMes("2026-11")).toEqual({ gte: dia("2026-11-01"), lt: dia("2026-12-01") });
    expect(rangoMes("2026-12")).toEqual({ gte: dia("2026-12-01"), lt: dia("2027-01-01") });
    expect(rangoMes("2026-13")).toBeNull();
    expect(rangoMes("x")).toBeNull();
  });

  it("marca lo que necesita acción: pendientes, confirmados sin nave y pendientes vencidos", () => {
    expect(tonoFila({ status: "PENDING", serviceDate: dia("2026-11-20") }, false, hoy)).toEqual({ tono: "atencion", label: "Pendiente" });
    expect(tonoFila({ status: "PENDING", serviceDate: dia("2026-11-01") }, false, hoy)).toEqual({ tono: "grave", label: "Pendiente vencido" });
    // Pedido que dejó un pasajero en la web: todavía no tiene precio.
    const web = "Pedido web PED-00ABCD · recibido 2026-11-10 12:00 · importe a cotizar.";
    expect(tonoFila({ status: "PENDING", serviceDate: dia("2026-11-20"), notes: web }, false, hoy)).toEqual({ tono: "atencion", label: "Pedido web · a cotizar" });
    expect(tonoFila({ status: "PENDING", serviceDate: dia("2026-11-01"), notes: web }, false, hoy)).toEqual({ tono: "grave", label: "Pedido web vencido" });
    expect(tonoFila({ status: "CONFIRMED", serviceDate: dia("2026-11-20"), notes: web }, true, hoy).label).toBe("Confirmado");
    expect(tonoFila({ status: "CONFIRMED", serviceDate: dia("2026-11-20") }, false, hoy)).toEqual({ tono: "atencion", label: "Confirmado · sin nave" });
    expect(tonoFila({ status: "CONFIRMED", serviceDate: dia("2026-11-20") }, true, hoy)).toEqual({ tono: "curso", label: "Confirmado" });
    expect(tonoFila({ status: "CONFIRMED", serviceDate: dia("2026-10-20") }, false, hoy)).toEqual({ tono: "curso", label: "Confirmado" });
    expect(tonoFila({ status: "COMPLETED", serviceDate: dia("2026-10-20") }, false, hoy)).toEqual({ tono: "ok", label: "Realizado" });
    expect(tonoFila({ status: "CANCELLED", serviceDate: dia("2026-12-20") }, false, hoy)).toEqual({ tono: "normal", label: "Cancelado" });
    // Salió hace dos días y vuelve mañana: está afuera, no «vencido».
    expect(tonoFila({ status: "PENDING", serviceDate: dia("2026-11-08"), endDate: dia("2026-11-11") }, false, hoy)).toEqual({ tono: "atencion", label: "Pendiente" });
    expect(tonoFila({ status: "CONFIRMED", serviceDate: dia("2026-11-08"), endDate: dia("2026-11-11") }, false, hoy)).toEqual({ tono: "atencion", label: "Confirmado · sin nave" });
  });

  it("agrupa por mes respetando el orden de llegada", () => {
    const grupos = agruparPorMes([{ serviceDate: dia("2026-11-10"), id: 1 }, { serviceDate: dia("2026-11-28"), id: 2 }, { serviceDate: dia("2026-12-02"), id: 3 }]);
    expect(grupos.map((g) => [g.clave, g.items.map((i) => i.id)])).toEqual([["2026-11", [1, 2]], ["2026-12", [3]]]);
  });

  it("ubica los viajes en curso en el mes de hoy y conserva la fecha original del viaje", () => {
    const viaje = { serviceDate: dia("2026-10-31"), endDate: hoy };
    const grupos = agruparPorMes([viaje, { serviceDate: hoy }, { serviceDate: dia("2026-12-01") }, { serviceDate: dia("2026-11-09") }], hoy);
    expect(grupos.map(g => [g.clave, g.items.length])).toEqual([["2026-11", 2], ["2026-12", 1], ["2026-11", 1]]);
    expect(grupos[0].items[0].serviceDate).toEqual(dia("2026-10-31"));
  });
});
