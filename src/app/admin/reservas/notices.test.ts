import { describe, expect, it } from "vitest";
import { reservationNotice, volverACobros } from "./notices";

describe("volver al listado", () => {
  it("conserva la cola y la página con las que se estaba trabajando", () => {
    // El admin filtra «Pago por confirmar» y valida: tiene que volver a esa misma cola
    // (19-nov: «validar un pago tiene que ser rápido y fácil para el admin»).
    expect(reservationNotice("/admin/reservas", "Pago validado con éxito.", "payment=pending-payment&page=1")).toBe(
      "/admin/reservas?payment=pending-payment&page=1&notice=Pago+validado+con+%C3%A9xito."
    );
  });

  it("sin filtros vuelve al listado pelado con el aviso", () => {
    expect(reservationNotice("/admin/reservas", "Comprobante rechazado.")).toBe(
      "/admin/reservas?notice=Comprobante+rechazado."
    );
  });
});

describe("volver a los pendientes de Contabilidad", () => {
  it("conserva mes, servicio y página después de guardar", () => {
    expect(volverACobros("month=2026-12&pendientes=aeropuerto&paginaCobros=2", "Pago registrado.")).toBe(
      "/admin/contabilidad?month=2026-12&pendientes=aeropuerto&paginaCobros=2&notice=Pago+registrado.#pendientes-de-cobro"
    );
  });
  it("vuelve a los ingresos del día o del resumen que abrió la reserva", () => {
    expect(volverACobros("month=2026-12&seccion=dia&fecha=2026-12-02")).toBe("/admin/contabilidad?month=2026-12&seccion=dia&fecha=2026-12-02#cont-d-ingresos");
    expect(volverACobros("month=2026-12&seccion=resumen")).toBe("/admin/contabilidad?month=2026-12#cont-r-ingresos");
  });
  it.each(["https://ejemplo.com", "month=2026-13&pendientes=publico", "month=2026-12&pendientes=otro", undefined])("descarta el contexto inválido %s", (valor) => {
    expect(volverACobros(valor)).toBeNull();
  });
});
