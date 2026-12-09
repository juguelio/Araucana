import { describe, expect, it } from "vitest";
import { paginateDays } from "./service-agenda";

describe("orden de la agenda desde hoy", () => {
  const today = "2026-12-31";
  const days = [
    { date: "2027-02-01", count: 1 },
    { date: "2027-01-01", count: 20 },
    { date: today, count: 30 },
    { date: "2026-12-30", count: 12 },
    { date: "2026-11-15", count: 3 }
  ];

  it("ordena antes de paginar y mantiene cada fecha completa al cambiar de año", () => {
    expect(paginateDays(days, 1, today)).toMatchObject({ dates: [today, "2027-01-01"], size: 50, total: 66 });
    expect(paginateDays(days, 2, today)).toMatchObject({
      dates: ["2027-02-01", "2026-12-30", "2026-11-15"], offset: 50, size: 16
    });
  });

  it("sin servicios hoy empieza por el próximo y si sólo hay historial empieza por el más reciente", () => {
    expect(paginateDays(days, 1, "2026-12-29").dates).toEqual(["2026-12-30", today]);
    expect(paginateDays(days, 1, "2027-03-01").dates).toEqual(["2027-02-01", "2027-01-01"]);
  });
});
