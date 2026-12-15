import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const appDir = join(process.cwd(), "src/app");
const source = (path: string) => readFileSync(join(appDir, path), "utf8");

/**
 * La tarjeta de contacto del home y el footer muestran teléfonos reales: un
 * valor redactado (`tel:+542****0285`) o un número sin `tel:` deja el botón
 * muerto en el celular, y en pantalla se lee el asterisco.
 */
describe("teléfonos de contacto", () => {
  it("el home tiene el teléfono fijo completo y sin redactar", () => {
    const page = source("page.tsx");
    expect(page).toContain('href="tel:+542972420285"');
    expect(page).not.toContain("****");
  });

  it("el footer repite el mismo número", () => {
    const footer = readFileSync(join(process.cwd(), "src/components/site-footer.tsx"), "utf8");
    expect(footer).toContain('href="tel:+542972420285"');
    expect(footer).not.toContain("****");
  });

  it("el botón de WhatsApp apunta al número de la agencia", () => {
    expect(source("page.tsx")).toContain('"https://wa.me/5492944649049"');
  });
});

/**
 * Home nueva (10-dic): el contacto es un bloque propio (`home-contacto-datos`) con un renglón por dato,
 * así no se leen pegados ("WhatsApp…↗02972 420285info@…").
 */
describe("contacto del home", () => {
  it("cada dato va en su propio renglón y el Instagram es el de la agencia", () => {
    const page = source("page.tsx");
    const bloque = page.slice(page.indexOf('className="home-contacto-datos"'), page.indexOf("</p>", page.indexOf('className="home-contacto-datos"')));
    expect(bloque).toContain('href="tel:+542972420285"');
    expect(bloque).toContain("mailto:info@araucana.com.ar");
    expect(page).toContain("https://www.instagram.com/viajesaraucana/");
    expect(page).not.toContain('"https://www.instagram.com/"');
  });
});

/**
 * Pie rediseñado (15-dic): además del teléfono, lleva a las tres formas de reservar, a Términos y
 * Privacidad, y al Instagram y WhatsApp de la agencia.
 */
describe("pie del sitio", () => {
  const footer = readFileSync(join(process.cwd(), "src/components/site-footer.tsx"), "utf8");

  it("lleva a cada servicio de /reservar, a Términos y a Privacidad", () => {
    for (const destino of ["/reservar?servicio=aeropuerto", "/reservar?servicio=transporte", "/reservar?servicio=especial", "/terminos", "/privacidad"]) {
      expect(footer).toContain(`"${destino}"`);
    }
  });

  it("usa el WhatsApp y el Instagram de la agencia", () => {
    expect(footer).toMatch(/import \{[^}]*officeWhatsApp[^}]*\} from "@\/lib\/public\/seo"/);
    expect(footer).toContain("href={officeWhatsApp}");
    const seo = readFileSync(join(process.cwd(), "src/lib/public/seo.ts"), "utf8");
    expect(seo).toContain('"https://wa.me/5492944649049"');
    expect(footer).toContain('"https://www.instagram.com/viajesaraucana/"');
  });
});
