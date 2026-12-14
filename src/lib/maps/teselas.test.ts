import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TESELAS } from "./teselas";

function archivosDeFuente(directorio: string, salida: string[] = []): string[] {
  for (const entrada of readdirSync(directorio)) {
    const ruta = join(directorio, entrada);
    if (statSync(ruta).isDirectory()) archivosDeFuente(ruta, salida);
    else if (/\.(ts|tsx|css)$/.test(entrada) && !entrada.endsWith(".test.ts")) salida.push(ruta);
  }
  return salida;
}

describe("teselas de los mapas", () => {
  it("no vuelve a pedirle las teselas a OpenStreetMap", () => {
    // OpenStreetMap bloquea por política de uso a las apps que las consumen directo: el panel mostraba
    // «403 Access blocked» en cada mosaico. La capa va por `agregarTeselas`, no por `L.tileLayer`.
    expect(TESELAS.url).not.toMatch(/openstreetmap/i);
  });

  it("no usa un proveedor que exija clave", () => {
    // CARTO pasó a exigir apikey: sin ella devuelve mosaicos en blanco con «API KEY REQUIRED» encima.
    expect(TESELAS.url).not.toMatch(/cartocdn|carto\.com/i);
  });

  it("no deja ningún componente pidiendo teselas de OpenStreetMap a mano", () => {
    const culpables = archivosDeFuente(join(process.cwd(), "src"))
      // Con esquema: así no matchea el comentario de este módulo, que explica por qué no se usa.
      .filter(archivo => /https?:\/\/[^"'`\s]*tile\.openstreetmap\.org/.test(readFileSync(archivo, "utf8")))
      .map(archivo => archivo.slice(process.cwd().length + 1));
    expect(culpables).toEqual([]);
  });

  it("lleva la atribución que exige el proveedor", () => {
    expect(TESELAS.attribution).toMatch(/OpenStreetMap/);
    expect(TESELAS.attribution).toMatch(/href=/);
  });
});
