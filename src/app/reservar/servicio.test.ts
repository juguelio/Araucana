import { describe, expect, it } from "vitest";
import { servicioDeRutas } from "./servicio";

describe("servicioDeRutas", () => {
  it("arranca por el aeropuerto, como «Reservar» del panel", () => {
    expect(servicioDeRutas({ hayAeropuerto: true, query: {} })).toBe("aeropuerto");
  });
  it("sin tarifa del aeropuerto sólo queda el transporte público, aunque el link pida la otra pestaña", () => {
    expect(servicioDeRutas({ hayAeropuerto: false, pedido: "aeropuerto", query: {} })).toBe("transporte");
  });
  it("la pestaña pedida en el link manda sobre el tramo", () => {
    expect(servicioDeRutas({ hayAeropuerto: true, pedido: "aeropuerto", query: { from: "Bariloche" } })).toBe("aeropuerto");
    expect(servicioDeRutas({ hayAeropuerto: true, pedido: "transporte", query: {} })).toBe("transporte");
  });
  it("un tramo por horario en el link abre el transporte público", () => {
    expect(servicioDeRutas({ hayAeropuerto: true, query: { from: "Bariloche" } })).toBe("transporte");
    expect(servicioDeRutas({ hayAeropuerto: true, query: { scheduleId: "abc" } })).toBe("transporte");
    expect(servicioDeRutas({ hayAeropuerto: true, query: { from: "  " } })).toBe("aeropuerto");
  });
  it("ignora una pestaña que no existe en la web", () => {
    expect(servicioDeRutas({ hayAeropuerto: true, pedido: "excursion", query: {} })).toBe("aeropuerto");
  });
  it("el viaje especial se abre sólo si el link lo pide, haya o no aeropuerto", () => {
    expect(servicioDeRutas({ hayAeropuerto: true, pedido: "especial", query: {} })).toBe("especial");
    expect(servicioDeRutas({ hayAeropuerto: false, pedido: "especial", query: {} })).toBe("especial");
    expect(servicioDeRutas({ hayAeropuerto: true, query: { from: "Bariloche" } })).toBe("transporte");
  });
});
