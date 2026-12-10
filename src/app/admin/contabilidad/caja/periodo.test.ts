import { expect, it } from "vitest";
import { enlaceCaja, periodoCaja } from "./periodo";
import { enHoraArgentina } from "@/lib/accounting/period";

it("abre siempre un único día y usa hoy cuando no se eligió una fecha válida", () => {
  const hoy = "2026-12-09";
  for (const fecha of [undefined, "", "2026-12", "2026-02-30", "2026-13-01"]) {
    expect(periodoCaja(fecha, hoy)).toMatchObject({ fecha: hoy, anterior: "2026-12-08", siguiente: "2026-12-10", actual: true });
  }
});

it("navega de a un día entre meses, años y días bisiestos", () => {
  expect(periodoCaja("2027-01-01", "2026-12-09")).toMatchObject({ anterior: "2026-12-31", siguiente: "2027-01-02", actual: false });
  expect(periodoCaja("2028-03-01", "2026-12-09").anterior).toBe("2028-02-29");
  expect(periodoCaja("2026-12-31", "2026-12-09").siguiente).toBe("2027-01-01");
});

it("consulta exactamente el día argentino, desde medianoche hasta la siguiente", () => {
  const { periodo } = periodoCaja("2026-12-09", "2026-12-09");
  expect(enHoraArgentina(periodo)).toMatchObject({
    from: new Date("2026-12-09T03:00:00Z"), to: new Date("2026-12-10T03:00:00Z")
  });
});

it("conserva el día, vuelo, medio, moneda y página en los enlaces del detalle", () => {
  const href = enlaceCaja("2026-12-09", { vista: "servicios", moneda: "USD", grupo: "aeropuerto", vuelo: "v1", pago: "CASH", pagina: 2 });
  expect(href).toBe("/admin/contabilidad/caja?fecha=2026-12-09&moneda=USD&grupo=aeropuerto&vuelo=v1&pago=CASH&pagina=2");
});
