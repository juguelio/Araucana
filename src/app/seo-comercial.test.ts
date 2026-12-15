import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LOCALES, localizePath } from "@/i18n/config";
import { getAirportFares } from "@/lib/airport/fares";
import { airportPath, commercialMetadata } from "@/lib/public/seo";
import { SITE_ORIGIN } from "@/lib/public/site-origin";
import sitemap from "./sitemap";
import AirportPage from "./traslados-aeropuerto-chapelco/page";

vi.mock("@/lib/booking/repository", () => ({ listPublicRoutes: async () => [{ slug: "traful" }] }));
vi.mock("@/lib/excursions/repository", () => ({ listPublicExcursions: async () => [{ id: "lagos" }] }));
vi.mock("@/lib/airport/fares", () => ({ getAirportFares: vi.fn() }));
vi.mock("@/components/site-footer", () => ({ SiteFooter: () => null }));
vi.mock("@/i18n/server", () => ({ getI18n: async () => ({ locale: "es" }) }));

describe("SEO comercial", () => {
  it("incluye las fichas públicas sin parámetros de reserva ni duplicados", async () => {
    const entries = await sitemap();
    const urls = entries.map(item => item.url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls).toContain(SITE_ORIGIN + "/rutas/traful");
    expect(urls.some(url => /[?#]|\/(admin|reservas|perfil|login|api)\b/.test(url))).toBe(false);
    for (const locale of LOCALES) {
      for (const path of [airportPath, "/excursiones/lagos", "/reservar"]) {
        const url = SITE_ORIGIN + localizePath(path, locale);
        const row = entries.find(entry => entry.url === url);
        expect(row?.alternates?.languages).toEqual(commercialMetadata(path, locale, "Viaje", "Detalle").alternates?.languages);
        expect(Object.values(row?.alternates?.languages ?? {})).toContain(url);
      }
    }
  });

  it("enlaza cada sentido habilitado y sólo ofrece ida y vuelta con ambas tarifas", async () => {
    const fare = { slug: "cpc", priceCents: 1234500, from: "CPC", to: "SMA", currency: "ARS" };
    vi.mocked(getAirportFares).mockResolvedValue({ ARRIVAL: fare, DEPARTURE: null });
    const one = renderToStaticMarkup(await AirportPage());
    expect(one).toContain("12.345");
    expect(one).toContain("sentido=ARRIVAL");
    expect(one).not.toMatch(/sentido=DEPARTURE|tramos=ida-y-vuelta/);
    vi.mocked(getAirportFares).mockResolvedValue({ ARRIVAL: fare, DEPARTURE: fare });
    const both = renderToStaticMarkup(await AirportPage());
    expect(both).toContain("sentido=DEPARTURE");
    expect(both).toContain("tramos=ida-y-vuelta");
  });
});
