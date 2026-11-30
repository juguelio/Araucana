import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpecialTripOrderSheet } from "./special-trip-order-sheet";
import { DEFAULT_LEGAL_COMPANIES } from "@/lib/special-trips/legal-companies";
import type { LegalCompanies } from "@/lib/special-trips/legal-companies";
import type { SpecialTripOrder } from "@/lib/special-trips/service-order";

const legal: LegalCompanies = {
  evyt: { ...DEFAULT_LEGAL_COMPANIES.evyt, signerName: "Firma EVyT", signerDocument: "10000001" },
  transport: {
    ...DEFAULT_LEGAL_COMPANIES.transport,
    "TROMPUL S.R.L.": {
      ...DEFAULT_LEGAL_COMPANIES.transport["TROMPUL S.R.L."],
      signerName: "Firma transporte",
      signerDocument: "10000002"
    }
  }
};

const trip = {
  id: "trip-1",
  serviceDate: new Date("2026-11-21T00:00:00Z"),
  endDate: null,
  client: "Bandurrias Rugby",
  passengers: 20,
  status: "CONFIRMED",
  contact: null,
  contactName: null,
  contactPhone: null,
  legs: [{ origin: "San Martín de los Andes", destination: "Cutral Co", country: "AR", stops: "", points: [] }],
  destinationSearch: "Cutral Co y regreso",
  notes: null,
  assignments: [{
    id: "asig-1",
    startsAt: new Date("2026-11-21T12:00:00Z"),
    endsAt: new Date("2026-11-21T20:00:00Z"),
    vehicle: { name: "13", licensePlate: "AF292GB", internalNumber: "13", owner: "TROMPUL S.R.L." },
    driver: { name: "Parra, Diego", email: "parra@example.com", driverProfile: { documentNumber: "30111222" } }
  }]
} as unknown as SpecialTripOrder;

describe("orden de servicio de transporte", () => {
  it("agrega la segunda hoja legal con empresa, vehículo, chofer y firmas", () => {
    const html = renderToStaticMarkup(createElement(SpecialTripOrderSheet, { trip, legal }));
    expect(html).toContain("Orden de Servicio de Transporte");
    expect(html).toContain("Trompul S.R.L.");
    expect(html).toContain("AF292GB");
    expect(html).toContain("Parra, Diego");
    expect(html).toContain("30111222");
    expect(html).toContain("Firma transporte");
    expect(html).toContain("Firma EVyT");
  });

  it("no imprime la hoja legal si no se pasan los datos de empresa", () => {
    const html = renderToStaticMarkup(createElement(SpecialTripOrderSheet, { trip }));
    expect(html).not.toContain("Orden de Servicio de Transporte");
  });
});
