import { describe, expect, it } from "vitest";
import { parseAccountingEntryInput } from "@/lib/accounting/service";
import { parseMoney } from "@/lib/special-trips/data";
import {
  esIngreso, importeArgentino, importeDeCobroDeViaje, puntuarCandidato, sugerirCobro, type CandidatoDeCobro
} from "./reconcile";
import type { MovimientoDelBanco } from "./statement";

const movimiento = (over: Partial<MovimientoDelBanco> = {}): MovimientoDelBanco => ({
  externalId: "ofx:1",
  postedAt: new Date(2026, 11, 5, 12, 0),
  amountCents: 4500000,
  currency: "ARS",
  description: "TRANSF",
  reference: null,
  counterparty: null,
  ...over
});

const candidato = (over: Partial<CandidatoDeCobro> = {}): CandidatoDeCobro => ({
  code: "ARC-2612-AAAA0001",
  shortCode: "AAAA01",
  saldoCents: 4500000,
  currency: "ARS",
  fecha: new Date(2026, 11, 5, 12, 0),
  nombre: "Ana Prueba",
  ...over
});

describe("puntuarCandidato", () => {
  it("la referencia exacta manda sobre todo lo demás", () => {
    const r = puntuarCandidato(movimiento({ reference: "ARC-2612-AAAA0001", amountCents: 999900 }), candidato());
    expect(r.puntaje).toBe(100);
    expect(r.motivo).toMatch(/referencia/i);
  });

  it("referencia + importe suma", () => {
    expect(puntuarCandidato(movimiento({ reference: "AAAA01" }), candidato()).puntaje).toBe(110);
  });

  it("importe igual y misma fecha", () => {
    expect(puntuarCandidato(movimiento(), candidato()).puntaje).toBe(70);
  });

  it("importe igual con días de diferencia baja el puntaje", () => {
    const dosDias = candidato({ fecha: new Date(2026, 11, 7, 12, 0) });
    expect(puntuarCandidato(movimiento(), dosDias).puntaje).toBe(55);
    const diezDias = candidato({ fecha: new Date(2026, 11, 15, 12, 0) });
    expect(puntuarCandidato(movimiento(), diezDias).puntaje).toBe(30);
  });

  it("importe distinto y sin referencia no es candidata", () => {
    expect(puntuarCandidato(movimiento({ amountCents: 1000 }), candidato()).puntaje).toBe(0);
  });

  it("no cruza monedas ni usa movimientos de salida", () => {
    expect(puntuarCandidato(movimiento(), candidato({ currency: "USD" })).puntaje).toBe(0);
    expect(puntuarCandidato(movimiento({ amountCents: -4500000 }), candidato()).puntaje).toBe(0);
  });
});

describe("sugerirCobro", () => {
  it("elige la candidata con más puntaje", () => {
    const conReferencia = candidato({ code: "ARC-2612-AAAA0009", shortCode: "AAAA09" });
    const s = sugerirCobro(movimiento({ reference: "ARC-2612-AAAA0009" }), [candidato(), conReferencia]);
    expect(s?.candidato.code).toBe("ARC-2612-AAAA0009");
  });

  it("en empate gana la más cercana en fecha", () => {
    const cerca = candidato({ code: "ARC-2612-AAAA0002", shortCode: "AAAA02", fecha: new Date(2026, 11, 4, 12, 0) });
    const lejos = candidato({ code: "ARC-2612-AAAA0003", shortCode: "AAAA03", fecha: new Date(2026, 11, 8, 12, 0) });
    expect(sugerirCobro(movimiento(), [lejos, cerca])?.candidato.code).toBe("ARC-2612-AAAA0002");
  });

  it("sin candidatas devuelve null", () => {
    expect(sugerirCobro(movimiento(), [candidato({ saldoCents: 1000 })])).toBeNull();
    expect(sugerirCobro(movimiento(), [])).toBeNull();
  });
});

const viaje = (over: Partial<CandidatoDeCobro> = {}): CandidatoDeCobro => ({
  kind: "SPECIAL_TRIP",
  id: "viaje:abc123",
  code: "Kosten S.A.",
  shortCode: "",
  saldoCents: 4500000,
  currency: "ARS",
  fecha: new Date(2026, 11, 5, 12, 0),
  nombre: "Kosten S.A.",
  aliases: ["Kosten S.A."],
  ...over
});

describe("viajes especiales como candidatos", () => {
  it("el cliente recurrente se reconoce por el nombre en el detalle", () => {
    const r = puntuarCandidato(movimiento({ description: "TRANSF KOSTEN S.A." }), viaje());
    expect(r.puntaje).toBe(110); // nombre + importe
    expect(r.motivo).toBe("La referencia y el importe coinciden");
  });

  it("sin importe igual, el nombre solo alcanza para sugerir", () => {
    const r = puntuarCandidato(movimiento({ amountCents: 1000, description: "TRANSF KOSTEN S.A." }), viaje());
    expect(r.puntaje).toBe(100);
    expect(r.motivo).toBe("El cliente aparece en el detalle");
  });

  it("un viaje sin precio acordado se sugiere por nombre, no por importe", () => {
    const sinPrecio = viaje({ saldoCents: null });
    expect(puntuarCandidato(movimiento({ description: "TRANSF KOSTEN S.A." }), sinPrecio).puntaje).toBe(100);
    expect(puntuarCandidato(movimiento({ description: "TRANSF OTRO" }), sinPrecio).puntaje).toBe(0);
  });

  it("no sugiere por importe cuando el viaje no tiene precio (no hay saldo que comparar)", () => {
    expect(puntuarCandidato(movimiento(), viaje({ saldoCents: null, aliases: [] })).puntaje).toBe(0);
  });

  it("ignora alias vacíos o muy cortos", () => {
    // `"".includes` daría true con cualquier detalle: un viaje sin nombre no puede sugerirse por eso.
    expect(puntuarCandidato(movimiento(), viaje({ aliases: ["", "  ", "AB"], saldoCents: 1000 })).puntaje).toBe(0);
  });

  it("en empate con una reserva, gana la que además coincide en importe", () => {
    const reserva = candidato({ code: "ARC-2612-XXXX0001", shortCode: "XXXX01", saldoCents: 1000 });
    const s = sugerirCobro(movimiento({ description: "TRANSF KOSTEN S.A.", amountCents: 4500000 }), [reserva, viaje()]);
    expect(s?.candidato.kind).toBe("SPECIAL_TRIP");
  });
});

describe("importeDeCobroDeViaje", () => {
  it("usa punto decimal, al revés que los egresos", () => {
    expect(importeDeCobroDeViaje(1250050)).toBe("12500.50");
    expect(importeDeCobroDeViaje(4500000)).toBe("45000.00");
  });

  it("vuelve a centavos por el parser de los cobros del viaje", () => {
    for (const cents of [1, 99, 100, 1250050, 4500000]) {
      expect(parseMoney(importeDeCobroDeViaje(cents))).toBe(cents);
    }
  });
});

describe("importeArgentino", () => {
  it("escribe el importe como lo espera Contabilidad", () => {
    expect(importeArgentino(1250050)).toBe("12.500,50");
    expect(importeArgentino(4500000)).toBe("45.000");
    expect(importeArgentino(-350000)).toBe("3.500");
  });

  it("ida y vuelta por el parser de Contabilidad sin perder centavos", () => {
    for (const cents of [1, 99, 100, 1250050, 4500000, 123456789]) {
      const entrada = parseAccountingEntryInput({ category: "OTHER", amount: importeArgentino(cents), occurredAt: "2026-11-06" });
      expect(entrada.amountCents).toBe(cents);
    }
  });
});

describe("esIngreso", () => {
  it("distingue entrada de salida", () => {
    expect(esIngreso(movimiento())).toBe(true);
    expect(esIngreso(movimiento({ amountCents: -1 }))).toBe(false);
  });
});
