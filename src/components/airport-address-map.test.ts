import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { lookupAirportAddress } from "@/lib/airport/address-lookup";
import { AirportAddressMap } from "./airport-address-map";

vi.mock("@/lib/airport/address-lookup", () => ({ lookupAirportAddress: vi.fn() }));

async function renderAddress(address: string) {
  const stream = await renderToReadableStream(createElement(AirportAddressMap, { address }));
  await stream.allReady;
  return new Response(stream).text();
}

it("muestra el punto encontrado por dirección como referencia en OpenStreetMap", async () => {
  vi.mocked(lookupAirportAddress).mockResolvedValueOnce({ point: [-40.151, -71.352], label: "Hotel del Lago" });
  const html = await renderAddress("Hotel del Lago");
  expect(html).toContain('aria-label="Ubicación de la dirección en OpenStreetMap"');
  expect(html).toContain("Ubicación de referencia");
});

it("ofrece buscar la dirección escrita cuando no se puede ubicar un punto", async () => {
  vi.mocked(lookupAirportAddress).mockRejectedValueOnce(new Error("Dirección desconocida"));
  const html = await renderAddress("El Sol & La Luna");
  expect(html).not.toContain('aria-label="Ubicación de la dirección en OpenStreetMap"');
  expect(html).toContain('href="https://www.openstreetmap.org/search?query=El+Sol+%26+La+Luna%2C+San+Mart%C3%ADn+de+los+Andes%2C+Neuqu%C3%A9n%2C+Argentina"');
});
