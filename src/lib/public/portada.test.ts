import { describe, expect, it } from "vitest";
import { esLaHome, portadaDelHosting, portadaElegida } from "./portada";

describe("portadaDelHosting", () => {
  it("sólo «clasica» vuelve a la anterior; el resto (vacío, otra cosa) sirve la nueva", () => {
    expect(portadaDelHosting("clasica")).toBe("clasica");
    expect(portadaDelHosting(" CLASICA ")).toBe("clasica");
    expect(portadaDelHosting("nueva")).toBe("nueva");
    expect(portadaDelHosting("")).toBe("nueva");
    expect(portadaDelHosting(undefined)).toBe("nueva");
    expect(portadaDelHosting(null)).toBe("nueva");
  });
});

describe("esLaHome", () => {
  it("la home es «/», «/en» y «/pt»; nada más", () => {
    expect(esLaHome("/")).toBe(true);
    expect(esLaHome("/en")).toBe(true);
    expect(esLaHome("/pt")).toBe(true);
    expect(esLaHome("/rutas")).toBe(false);
    expect(esLaHome("/en/rutas")).toBe(false);
    expect(esLaHome("/portada-clasica")).toBe(false);
  });
});

describe("portadaElegida", () => {
  it("sin nada configurado sirve la nueva", () => {
    expect(portadaElegida("/", "")).toBe("nueva");
  });

  it("el hosting manda cuando no hay parámetro", () => {
    expect(portadaElegida("/", "", "clasica")).toBe("clasica");
    expect(portadaElegida("", "", "clasica")).toBe("clasica");
  });

  it("el parámetro gana sobre el hosting, para comparar las dos", () => {
    expect(portadaElegida("/", "?portada=clasica", "nueva")).toBe("clasica");
    expect(portadaElegida("/", "?portada=nueva", "clasica")).toBe("nueva");
    expect(portadaElegida("/en", "?portada=clasica")).toBe("clasica");
  });

  it("un valor raro en el parámetro no rompe: se usa el del hosting", () => {
    expect(portadaElegida("/", "?portada=otra", "clasica")).toBe("clasica");
    expect(portadaElegida("/", "?portada=", "nueva")).toBe("nueva");
  });

  it("fuera de la home el interruptor no hace nada", () => {
    expect(portadaElegida("/rutas", "?portada=clasica", "clasica")).toBe("nueva");
    expect(portadaElegida("/admin", "", "clasica")).toBe("nueva");
  });
});
