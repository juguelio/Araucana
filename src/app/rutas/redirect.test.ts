import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("/rutas → /reservar", () => {
  it("redirige para siempre a /reservar con la misma búsqueda y el mismo idioma", () => {
    const source = readFileSync(join(process.cwd(), "src/app/rutas/page.tsx"), "utf8");
    expect(source).toContain("permanentRedirect(localizePath(`/reservar");
    expect(source).toContain("query.append(key, item)");
  });
});
