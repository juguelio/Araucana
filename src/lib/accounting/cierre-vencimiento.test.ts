import { describe, expect, it } from "vitest";
import { estaCerrado, excepcionHasta, fechaYHora, reabiertoAhora } from "./cierre";

/**
 * La regla del cierre con vencimiento. Fechas fijas: nada depende de que el test corra a una hora
 * concreta.
 */
const ahora = new Date("2026-12-07T12:00:00Z");
const hace2h = new Date("2026-12-07T10:00:00Z");
const en1h = new Date("2026-12-07T13:00:00Z");
const ayer = new Date("2026-12-06T12:00:00Z");

describe("cierre de mes", () => {
  it("un mes sin cierre no está cerrado", () => {
    expect(estaCerrado(null, ahora)).toBe(false);
    expect(reabiertoAhora(null, ahora)).toBe(false);
    expect(excepcionHasta(null, ahora)).toBeNull();
  });

  it("cerrado sin reabrir: cerrado", () => {
    const cierre = { closedAt: ayer, reopenedAt: null, reopenedUntil: null };
    expect(estaCerrado(cierre, ahora)).toBe(true);
    expect(excepcionHasta(cierre, ahora)).toBeNull();
  });

  it("reabierto con vencimiento futuro: abierto, y la pantalla puede decir hasta cuándo", () => {
    const cierre = { closedAt: ayer, reopenedAt: hace2h, reopenedUntil: en1h };
    expect(estaCerrado(cierre, ahora)).toBe(false);
    expect(excepcionHasta(cierre, ahora)).toEqual(en1h);
  });

  it("la excepción vence sola: a la hora indicada el mes vuelve a estar cerrado", () => {
    const cierre = { closedAt: ayer, reopenedAt: hace2h, reopenedUntil: new Date("2026-12-07T11:59:00Z") };
    expect(estaCerrado(cierre, ahora)).toBe(true);
    expect(excepcionHasta(cierre, ahora)).toBeNull();
  });

  it("justo en el segundo del vencimiento ya está cerrado", () => {
    const cierre = { closedAt: ayer, reopenedAt: hace2h, reopenedUntil: ahora };
    expect(estaCerrado(cierre, ahora)).toBe(true);
  });

  it("reabierto sin vencimiento (fila vieja) sigue abierto: no se rompe lo que ya andaba", () => {
    const cierre = { closedAt: ayer, reopenedAt: hace2h, reopenedUntil: null };
    expect(estaCerrado(cierre, ahora)).toBe(false);
    expect(excepcionHasta(cierre, ahora)).toBeNull();
  });

  it("si después de reabrir se volvió a cerrar, manda el último cierre", () => {
    const cierre = { closedAt: new Date("2026-12-07T11:00:00Z"), reopenedAt: hace2h, reopenedUntil: en1h };
    expect(estaCerrado(cierre, ahora)).toBe(true);
  });
});

describe("hora del banner", () => {
  it("se muestra en hora de Argentina", () => {
    // 2026-12-07T21:30Z = 18:30 en Buenos Aires (UTC-3).
    expect(fechaYHora(new Date("2026-12-07T21:30:00Z"))).toBe("7/12 a las 18:30");
  });
});
