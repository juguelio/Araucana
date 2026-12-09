import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(join(process.cwd(), "src", ruta), "utf8");

// Mientras la reserva online está apagada, la web muestra el buscador pero ningún botón para confirmar (8-dic).
describe("reserva web apagada", () => {
  it.each([
    "app/reservar/[slug]/checkout-form.tsx",
    "app/reservar/[slug]/airport-checkout-form.tsx",
    "app/reservar/[slug]/ida-y-vuelta/round-trip-checkout-form.tsx"
  ])("cada botón de confirmar de %s depende de `confirmable`", (ruta) => {
    const fuente = leer(ruta);
    const botones = [...fuente.matchAll(/type="submit"/g)];
    expect(botones.length).toBeGreaterThan(0);
    for (const boton of botones) {
      expect(fuente.slice(Math.max(0, boton.index - 250), boton.index)).toContain("confirmable ?");
    }
    expect(fuente).toContain("if (!confirmable) { event.preventDefault(); return; }");
  });

  it("/reservar sólo deja confirmar con PUBLIC_BOOKING_ENABLED prendido", () => {
    expect(leer("app/reservar/page.tsx")).toContain("<ReservaWebProvider confirmable={publicBookingEnabled}");
  });
});
