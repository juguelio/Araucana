import { expect, it } from "vitest";
import { enlaceCaja, periodoCaja } from "./periodo";

it("conserva enlaces mensuales, navega entre años y usa hoy en el mes actual", () => {
  const hoy = "2026-12-09";
  expect(periodoCaja({ month: "2026-12" }, hoy)).toMatchObject({ fecha: hoy, siguiente: "2027-01-01", actual: true });
  expect(periodoCaja({ month: "2027-01" }, hoy)).toMatchObject({ anterior: "2026-12-31", fecha: "2027-01-01" });
  expect(periodoCaja({ month: "2026-13" }, hoy).fecha).toBe(hoy);
  expect(periodoCaja({ periodo: "dia", fecha: "2026-02-30" }, hoy).fecha).toBe(hoy);
});

it("la semana va de lunes a domingo y al paginar mantiene moneda, chofer y medio", () => {
  const semana = periodoCaja({ periodo: "semana", fecha: "2027-01-01" }, "2026-12-30");
  expect(semana).toMatchObject({ anterior: "2026-12-27", siguiente: "2027-01-04", actual: true });
  const href = enlaceCaja("semana", semana.fecha, { vista: "choferes", grupo: "chofer-123", moneda: "USD", medio: "CASH", pagina: 2 });
  expect(href).toContain("periodo=semana&fecha=2027-01-01&vista=choferes&moneda=USD&grupo=chofer-123&medio=CASH&pagina=2");
});
