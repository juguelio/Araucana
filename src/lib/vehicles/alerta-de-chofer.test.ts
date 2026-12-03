import { describe, expect, it } from "vitest";
import { alertaDeChofer } from "./alerta-de-chofer";

const HOY = new Date("2026-12-03T12:00:00Z");
const dia = (offset: number) => new Date(Date.UTC(2026, 11, 3 + offset));

describe("red flag del chofer al asignar", () => {
  it("avisa la licencia vencida con la categoría y los días que pasaron", () => {
    expect(alertaDeChofer({ licenseCategory: "D2", licenseExpiresAt: dia(-5) }, HOY))
      .toEqual({ label: "Licencia D2 venció hace 5 días", level: "vencido" });
  });

  it("avisa lo que vence dentro de los 90 días", () => {
    expect(alertaDeChofer({ licenseCategory: "D1", licenseExpiresAt: dia(20) }, HOY))
      .toEqual({ label: "Licencia D1 vence en 20 días", level: "proximo" });
  });

  it("también mira los antecedentes, y muestra el más urgente", () => {
    expect(alertaDeChofer({ licenseCategory: "D3", licenseExpiresAt: dia(60), criminalRecordExpiresAt: dia(-1) }, HOY)?.label)
      .toBe("Antecedentes venció hace 1 día");
  });

  it("el día del vencimiento dice que vence hoy", () => {
    expect(alertaDeChofer({ criminalRecordExpiresAt: dia(0) }, HOY)?.label).toBe("Antecedentes vence hoy");
  });

  it("no marca nada si está al día, sin perfil o sin fechas", () => {
    expect(alertaDeChofer({ licenseExpiresAt: dia(300), criminalRecordExpiresAt: dia(200) }, HOY)).toBeNull();
    expect(alertaDeChofer({}, HOY)).toBeNull();
    expect(alertaDeChofer({ licenseCategory: "D1" }, HOY)).toBeNull();
  });

  it("acepta la fecha serializada que llega del server", () => {
    expect(alertaDeChofer({ licenseExpiresAt: "2026-11-30T00:00:00.000Z" }, HOY)?.level).toBe("vencido");
  });
});
