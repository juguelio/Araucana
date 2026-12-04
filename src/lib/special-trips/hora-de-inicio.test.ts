import { describe, expect, it } from "vitest";
import { horaDeMinutos, minutosDeHora } from "./data";

describe("hora de inicio del recorrido (#479)", () => {
  it("acepta la hora como la escribe el cliente, con o sin cero adelante", () => {
    expect(minutosDeHora("03:15")).toBe(195);
    expect(minutosDeHora("3:15")).toBe(195);
    expect(minutosDeHora(" 15:00 ")).toBe(900);
    expect(minutosDeHora("00:00")).toBe(0);
    expect(minutosDeHora("23:59")).toBe(1439);
  });

  it("un viaje sin hora sigue siendo válido (los que ya estaban cargados)", () => {
    expect(minutosDeHora("")).toBeNull();
  });

  it("rechaza lo que no es una hora", () => {
    expect(minutosDeHora("24:00")).toBeNull();
    expect(minutosDeHora("12:60")).toBeNull();
    expect(minutosDeHora("3 de la tarde")).toBeNull();
    expect(minutosDeHora("15")).toBeNull();
  });

  it("vuelve a texto para el input y la orden de servicio", () => {
    expect(horaDeMinutos(195)).toBe("03:15");
    expect(horaDeMinutos(0)).toBe("00:00");
    expect(horaDeMinutos(1439)).toBe("23:59");
    expect(horaDeMinutos(null)).toBe("");
    expect(horaDeMinutos(1440)).toBe("");
  });

  it("ida y vuelta estable", () => {
    for (const texto of ["00:00", "07:05", "15:30", "23:59"]) {
      expect(horaDeMinutos(minutosDeHora(texto))).toBe(texto);
    }
  });
});
