import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const appDir = join(process.cwd(), "src/app");

function readAppFile(path: string) {
  return readFileSync(join(appDir, path), "utf8");
}

/**
 * Los links de alta intención llevan `prefetch`: el idioma se resuelve con
 * `localizePath`, así que se verifica la navegación del header y la CTA de reserva.
 */
describe("high intent route prefetching", () => {
  it("prefetches primary route entry points from the global navigation", () => {
    const source = readAppFile("layout.tsx");

    expect(source).toContain('localizePath(link.href, locale)');
    expect(source).toContain("prefetch={true}");
    expect(source).toContain('label: nav.transfers, href: "/reservar"');
  });

  it("prefetches route selection links from the home page", () => {
    const source = readAppFile("page.tsx");

    expect(source).toContain('const home = (path: string) => localizePath(path, locale)');
    // Home nueva (10-dic): las tarjetas de viaje conservan el recorrido elegido y «Pedir cotización» al viaje especial.
    expect(source).toContain('href={viaje.href} prefetch={true}');
    expect(source).toContain('href={home("/reservar?servicio=especial")} prefetch={true}');
    expect(source).toContain('servicio: "transporte", from: ruta.from, to: ruta.to');
    expect(source).toContain("href: aeropuertoHref(sentido)");
  });

  it("prefetches dynamic route cards and reservation CTAs", () => {
    // `/reservar` (antes `/rutas`) no tiene tarjetas de rutas (8-dic): todo sale del buscador, y sus pestañas no se
    // precargan porque la del aeropuerto consulta los vuelos del día.
    expect(readAppFile("rutas/[slug]/page.tsx")).toContain('<Link className="cream-button" href={`/reservar/${route.slug}`} prefetch={true}>');
    expect(readAppFile("cruce-a-chile/page.tsx")).toContain("prefetch={true}");
  });
});
