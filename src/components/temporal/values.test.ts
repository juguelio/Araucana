import { describe, expect, it } from "vitest";
import { displayTemporal, isOffered, parseTemporal, type TemporalKind } from "./values";

describe("valores civiles del selector", () => {
  it.each<[TemporalKind, string, string]>([
    ["date", "29022028", "2028-02-29"], ["date", "07/12/2026", "2026-12-07"],
    ["time", "0810", "08:10"], ["time", "807", "08:07"], ["time", "0000", "00:00"],
    ["time", "23:59", "23:59"], ["time", "8:3", "08:03"], ["date", "1/5/2032", "2032-05-01"],
    ["month", "122026", "2026-12"], ["month", "2/2028", "2028-02"],
    ["datetime-local", "07/12/2026 0003", "2026-12-07T00:03"], ["datetime-local", "2026-12-07T23:59", "2026-12-07T23:59"]
  ])("convierte %s %s en %s y recupera el mismo valor al editar", (kind, raw, expected) => {
    expect(parseTemporal(kind, raw)).toBe(expected);
    expect(parseTemporal(kind, displayTemporal(kind, expected))).toBe(expected);
    expect(parseTemporal(kind, "")).toBe("");
  });

  it.each<[TemporalKind, string]>([
    ["date", "29/02/2026"], ["date", "31/04/2026"], ["month", "13/2026"], ["time", "24:00"],
    ["time", "18:60"], ["datetime-local", "2026-12-07"], ["datetime-local", "2026-12-07T15:00Z"]
  ])("rechaza %s incompleto o imposible %s", (kind, value) => {
    expect(parseTemporal(kind, value)).toBeNull();
  });

  it("mantiene los dos extremos, los días sin cupo y la precisión de minutos", () => {
    const limits = { min: "2028-02-27", max: "2028-03-02", availableValues: ["2028-02-27", "2028-02-29", "2028-03-02"] };
    expect(isOffered("2028-02-27", limits)).toBe(true);
    expect(isOffered("2028-03-02", limits)).toBe(true);
    expect(isOffered("2028-02-28", limits)).toBe(false);
    expect(isOffered("2028-03-03", limits)).toBe(false);
    expect(isOffered("09:31", { max: "09:30" })).toBe(false);
    expect(isOffered("2028-02-27", { availableValues: [] })).toBe(false);
  });
});
