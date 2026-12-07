import { describe, expect, it } from "vitest";
import { estaCerrado, mesDeFecha, nombreDelMes } from "./cierre";

describe("cierre de mes", () => {
  it("un mes nunca cerrado está abierto", () => {
    expect(estaCerrado(null)).toBe(false);
    expect(estaCerrado(undefined)).toBe(false);
  });

  it("cerrado sin reabrir está cerrado", () => {
    expect(estaCerrado({ closedAt: new Date("2026-12-07T10:00:00Z"), reopenedAt: null })).toBe(true);
  });

  it("reabierto después del cierre vuelve a estar abierto", () => {
    expect(estaCerrado({
      closedAt: new Date("2026-12-07T10:00:00Z"),
      reopenedAt: new Date("2026-12-08T09:00:00Z")
    })).toBe(false);
  });

  it("si se volvió a cerrar después de reabrir, está cerrado otra vez", () => {
    expect(estaCerrado({
      closedAt: new Date("2026-12-09T10:00:00Z"),
      reopenedAt: new Date("2026-12-08T09:00:00Z")
    })).toBe(true);
  });

  it("el período de una fecha usa el mismo criterio que el reporte (mes UTC)", () => {
    expect(mesDeFecha(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12");
    expect(mesDeFecha(new Date("2027-01-01T00:30:00Z"))).toBe("2027-01");
  });

  it("el nombre del mes se lee como se dice", () => {
    expect(nombreDelMes("2026-12")).toBe("diciembre de 2026");
    expect(nombreDelMes("2026-01")).toBe("enero de 2026");
    expect(nombreDelMes("raro")).toBe("raro");
  });
});
