import { describe, expect, it } from "vitest";
import { read, utils } from "xlsx";
import { archivoBpn } from "./bpn-xls";
import { balanceHaberes, fechaAcreditable, importeOpcional, revisarHaberes } from "./haberes";

const fila = { receiptCents: 21000000, recordedAdvanceCents: 15000000, manualAdvanceCents: 0, includedAdvanceCents: 0,
  extraCents: 0, recordedPaymentCents: 0, bpnCents: 21000000, patagoniaCents: 0, cashCents: 0, transferCents: 0,
  destinationName: "Titular de prueba", cbu: "0000000000000000000001", cuit: "20000000001" };

describe("revisión de haberes", () => {
  it("localiza la diferencia de un adelanto omitido", () => {
    expect(balanceHaberes(fila).diferencia).toBe(-15000000);
    expect(revisarHaberes(fila)).toContain("supera");
    expect(revisarHaberes({ ...fila, bpnCents: 6000000 })).toBe("");
  });
  it("aplica sólo el adelanto fuera del recibo y descuenta pagos previos antes de repartir por canal", () => {
    const mixta = { ...fila, includedAdvanceCents: 10000000, manualAdvanceCents: 2000000, recordedPaymentCents: 3000000,
      extraCents: 1000000, bpnCents: 5000000, patagoniaCents: 2000000, cashCents: 3000000, transferCents: 2000000 };
    expect(balanceHaberes(mixta)).toMatchObject({ pendiente: 12000000, diferencia: 0 });
    expect(revisarHaberes(mixta)).toBe("");
    expect(revisarHaberes({ ...mixta, includedAdvanceCents: 17000001 })).toContain("adelantos");
  });
  it("exige destino completo sólo para BPN", () => {
    expect(revisarHaberes({ ...fila, bpnCents: 6000000, cbu: "" })).toContain("CBU");
    expect(revisarHaberes({ ...fila, bpnCents: 0, cashCents: 6000000, cbu: "", cuit: "" })).toBe("");
  });
  it("valida el calendario y los importes locales", () => {
    expect(fechaAcreditable("2027-01-11", "2027-01-08")).toBe(true);
    for (const s of ["2027-01-08", "2027-01-09", "2027-01-10", "2027-02-31"]) expect(fechaAcreditable(s, "2027-01-08")).toBe(false);
    expect(importeOpcional("1.200,03")).toBe(120003);
    expect(importeOpcional("0,00")).toBe(0);
    expect(importeOpcional("-1")).toBe(null);
  });
  it("genera Excel binario con identificadores de texto, centavos y fecha de Excel", () => {
    const archivo = archivoBpn([{ ...fila, bpnCents: 6000003 }], "ARS", "Noviembre2026", "2026-12-02");
    expect(Buffer.from(archivo.slice(0, 8)).toString("hex")).toBe("d0cf11e0a1b11ae1");
    const libro = read(archivo, { cellDates: true, cellNF: true });
    expect(libro.SheetNames).toEqual(["Pago de haberes", "AYUDA"]);
    const h = libro.Sheets["Pago de haberes"];
    expect(h.A2).toMatchObject({ t: "s", v: fila.cbu });
    expect(h.B2.t).toBe("s");
    expect(h.D2).toMatchObject({ t: "n", v: 60000.03 });
    expect(h.G2.t).toBe("d");
    expect(utils.sheet_to_json(h)).toHaveLength(1);
  });
});
