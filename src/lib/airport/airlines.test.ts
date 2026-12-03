import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AIRLINE_LOGO_CODES, airlineBadgeLabel, airlineLogo, airlineName, flightAirlineCode } from "./airlines";

describe("identidad de aerolínea", () => {
  it("reconoce el operador o el prefijo del vuelo cuando falta el operador", () => {
    expect(airlineLogo(flightAirlineCode({ airline: "Aerolineas Argentinas", number: "AR1654" }))).toBe("/airlines/AR.png");
    expect(airlineLogo(flightAirlineCode({ airline: null, number: "JA 3182" }))).toBe("/airlines/JA.png");
    expect(flightAirlineCode({ airline: "Fly Patagonia", number: "AR1654" })).toBe("FLY PATAGONIA");
    expect(flightAirlineCode({ airline: null, number: "LV-ABC" })).toBeNull();
  });

  it("traduce el código a un nombre legible", () => {
    expect(airlineName("AR")).toBe("Aerolíneas Argentinas");
    expect(airlineName("wj")).toBe("JetSMART");
    expect(airlineName("AJ")).toBe("American Jet");
  });

  it("si no la conocemos, devuelve el código (no inventa un nombre)", () => {
    expect(airlineName("ZZ")).toBe("ZZ");
    expect(airlineName(null)).toBeNull();
    expect(airlineName("  ")).toBeNull();
  });

  it("devuelve logo sólo de las aerolíneas que tenemos cargadas", () => {
    expect(airlineLogo("ar")).toBe("/airlines/AR.png");
    expect(airlineLogo("ZZ")).toBeNull();
  });

  it("encuentra el logo de American Jet venga como IATA (AJ) o ICAO (AJB)", () => {
    expect(airlineLogo("AJ")).toBe("/airlines/AJ.png");
    expect(airlineLogo("ajb")).toBe("/airlines/AJ.png");
  });

  it("no promete un logo que no está en public/airlines (imagen rota en el badge)", () => {
    const dir = path.join(process.cwd(), "public/airlines");
    const faltantes = [...AIRLINE_LOGO_CODES].filter((code) => !existsSync(path.join(dir, `${code}.png`)));
    expect(faltantes).toEqual([]);
  });
});

describe("badge sin logo: nombre largo de operador", () => {
  it("usa las iniciales cuando el operador viene escrito con nombre", () => {
    expect(airlineBadgeLabel("Fly Patagonia")).toBe("FP");
    expect(airlineBadgeLabel("american jet charter")).toBe("AJC");
  });

  it("deja los códigos cortos como están y no rompe con vacío", () => {
    expect(airlineBadgeLabel("AR")).toBe("AR");
    expect(airlineBadgeLabel("AJB")).toBe("AJB");
    expect(airlineBadgeLabel(null)).toBe("—");
  });
});
