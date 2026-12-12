import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getDictionary } from "@/i18n/dictionaries";

const page = readFileSync("src/app/page.tsx", "utf8");

describe("home nueva", () => {
  it("la barra de reserva abre el mismo buscador de /reservar, no una copia", () => {
    expect(page).toContain("<PublicAirportCheckout");
    expect(page).toContain("<PublicTripSearch");
    expect(page).toContain("<PedidoEspecialForm");
    expect(page).toContain("<ReservaWebProvider confirmable={publicBookingEnabled}");
  });

  it("los precios salen de la base, no del texto", () => {
    expect(page).toContain("getAirportFares()");
    expect(page).toContain("getTripCatalog()");
    for (const locale of ["es", "en", "pt"] as const) {
      expect(JSON.stringify(getDictionary(locale).homeNueva)).not.toMatch(/\$\s?\d/);
    }
  });

  it("la portada va con foto: sin video", () => {
    expect(page).not.toContain("<video");
    expect(page).toContain("portada-ruta");
  });

  it("mantiene las anclas que usan el menú y el pie", () => {
    for (const id of ["reservar", "servicios", "destinos", "nosotros", "contacto"]) expect(page).toContain(`id="${id}"`);
  });

  it("no publica marcadores sin completar", () => {
    for (const locale of ["es", "en", "pt"] as const) {
      expect(JSON.stringify(getDictionary(locale).homeNueva)).not.toMatch(/\[[A-ZÁÉÍÓÚ ]+\]/);
    }
  });

  it("la bajada de la portada no repite la palabra clave del título (pedido de Jugue, 11-dic)", () => {
    for (const locale of ["es", "en", "pt"] as const) {
      const { eyebrow, title } = getDictionary(locale).homeNueva.hero;
      for (const palabra of ["traslado", "transfer", "reserv", "book"]) {
        if (title.toLowerCase().includes(palabra)) expect(eyebrow.toLowerCase()).not.toContain(palabra);
      }
    }
  });
});
