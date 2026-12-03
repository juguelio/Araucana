import { describe, expect, it } from "vitest";
import { alertaDeNave } from "./alerta-de-nave";

const HOY = new Date("2026-12-03T12:00:00Z");
const dia = (offset: number) => new Date(Date.UTC(2026, 11, 3 + offset));

describe("red flag de la nave al asignar", () => {
  it("avisa el papel vencido con los días que pasaron", () => {
    expect(alertaDeNave({ technicalInspectionDueAt: dia(-12) }, HOY)).toEqual({ label: "Técnica vencida hace 12 días", level: "vencido" });
  });

  it("avisa lo que vence dentro de los 90 días", () => {
    expect(alertaDeNave({ rtoDueAt: dia(25) }, HOY)).toEqual({ label: "RTO vence en 25 días", level: "proximo" });
  });

  it("el día del vencimiento dice que vence hoy", () => {
    expect(alertaDeNave({ policyDueAt: dia(0) }, HOY)).toEqual({ label: "Póliza vence hoy", level: "proximo" });
  });

  it("muestra el papel más urgente cuando hay varios", () => {
    expect(alertaDeNave({ technicalInspectionDueAt: dia(40), rtoDueAt: dia(-2) }, HOY)?.label).toBe("RTO vencida hace 2 días");
  });

  it("no marca nada si está todo al día o sin fechas", () => {
    expect(alertaDeNave({ technicalInspectionDueAt: dia(300), rtoDueAt: dia(200) }, HOY)).toBeNull();
    expect(alertaDeNave({}, HOY)).toBeNull();
    expect(alertaDeNave({ rtoDueAt: null }, HOY)).toBeNull();
  });

  it("acepta la fecha serializada que llega del server", () => {
    expect(alertaDeNave({ rtoDueAt: "2026-11-28T00:00:00.000Z" }, HOY)?.level).toBe("vencido");
  });
});
