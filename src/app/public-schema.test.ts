import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LOCALES } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getI18n } from "@/i18n/server";
import { PublicSchema } from "@/components/public-schema";
import { agency } from "@/lib/public/seo";
import SupportPage from "./soporte/page";
import AirportPage from "./traslados-aeropuerto-chapelco/page";
import robots from "./robots";

vi.mock("@/components/site-footer", () => ({ SiteFooter: () => null }));
vi.mock("@/i18n/server", () => ({ getI18n: vi.fn() }));
vi.mock("@/lib/booking/repository", () => ({
  listPublicRoutes: async () => [{ from: "Villa Traful", to: "Villa La Angostura", internalId: "never-export" }]
}));
vi.mock("@/lib/airport/fares", () => ({
  getAirportFares: async () => ({ ARRIVAL: { currency: "ARS", priceCents: 451235 }, DEPARTURE: null })
}));

function graph(html: string) {
  const json = html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)?.[1];
  return JSON.parse(json!)["@graph"];
}

describe("información pública para rastreadores", () => {
  it.each(LOCALES)("cada pregunta y respuesta está también en la página en %s", async locale => {
    vi.mocked(getI18n).mockResolvedValue({ locale, dict: getDictionary(locale) });
    const html = renderToStaticMarkup(await SupportPage());
    const [office, faq] = graph(html);
    expect(office).toEqual(agency);
    expect(faq.mainEntity).toHaveLength(7);
    const visible = html.split("<main")[1].replaceAll("&#x27;", "'");
    for (const question of faq.mainEntity) {
      expect(visible).toContain(question.name);
      expect(visible).toContain(question.acceptedAnswer.text);
    }
    expect(html).not.toContain("never-export");
    expect(visible).toContain("Villa Traful → Villa La Angostura");
    expect(visible).toContain("Mariano Moreno 829");
    const [, transfer] = graph(renderToStaticMarkup(await AirportPage()));
    expect(transfer.offers).toHaveLength(1);
    expect(transfer.offers[0]).toMatchObject({ price: "4512.35", priceCurrency: "ARS" });
    expect(transfer.provider["@id"]).toBe(office["@id"]);
  });

  it("serializa texto del catálogo sin inyectar HTML", () => {
    const name = "</script><b>prueba</b>";
    const html = renderToStaticMarkup(createElement(PublicSchema, { nodes: [{ name }] }));
    expect(html).not.toContain(name);
    expect(graph(html)[1].name).toBe(name);
  });

  it("mantiene la política pública común y excluye páginas personales", () => {
    expect(robots().rules).not.toHaveProperty("allow");
    expect(robots().rules).toMatchObject({ userAgent: "*", disallow:
      expect.arrayContaining(["/admin", "/api/", "/perfil", "/pt/mis-viajes", "/en/reservas/", "/orden/"]) });
  });
});
