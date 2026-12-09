import { afterEach, expect, it, vi } from "vitest";
import osm from "./data/sma-osm-intersections.json";
import { lookupAirportIntersection } from "./intersection-lookup";
import { distanciaMetros } from "./paihuen";

afterEach(() => vi.unstubAllGlobals());

it("encuentra cada par de calles del mapa municipal en ambos órdenes sin consultar la red", async () => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);
  for (const { streets, point: [lat, lng] } of osm.nodes) {
    for (const first of streets) {
      for (const second of streets) {
        if (first === second) continue;
        const query = `${first} y ${second}`;
        const matches = await lookupAirportIntersection(query);
        // Puede haber un punto de GeoRef equivalente o varias esquinas con los mismos nombres.
        expect(matches.some(({ point }) => distanciaMetros(point, [lat, lng]) < 25), query).toBe(true);
      }
    }
  }
  expect(fetchProvider).not.toHaveBeenCalled();
});

it("no confunde Amancay Sur con el tramo que llega a Los Cipreses", async () => {
  const fetchGeoRef = vi.fn().mockResolvedValue(Response.json({ direcciones: [] }));
  vi.stubGlobal("fetch", fetchGeoRef);
  await expect(lookupAirportIntersection("Los Cipreses y Amancay Norte")).resolves.toMatchObject([
    { point: [-40.152787, -71.336488], source: "georef" }
  ]);
  expect(fetchGeoRef).not.toHaveBeenCalled();
  await expect(lookupAirportIntersection("Los Cipreses y Amancay Sur")).resolves.toEqual([]);
});

it("respeta otra localidad y conserva sus cruces distintos con coordenadas", async () => {
  const corner = (label: string, lat: number | null, lon: number | null) => ({
    nomenclatura: label, calle_cruce_1: { id: "cruce" }, ubicacion: { lat, lon }
  });
  const fetchGeoRef = vi.fn().mockResolvedValue(Response.json({
    direcciones: [
      corner("Av. San Martín y Belgrano", -39.951, -71.073),
      corner("San Martín y Belgrano", -39.952, -71.074),
      corner("Cruce sin coordenadas", null, null)
    ]
  }));
  vi.stubGlobal("fetch", fetchGeoRef);

  await expect(lookupAirportIntersection("San Martín esquina con Belgrano, Junín de los Andes")).resolves.toEqual([
    { label: "Av. San Martín y Belgrano", point: [-39.951, -71.073], source: "georef" },
    { label: "San Martín y Belgrano", point: [-39.952, -71.074], source: "georef" }
  ]);
  const [url] = fetchGeoRef.mock.calls[0];
  expect(url.searchParams.get("direccion")).toBe("San Martín y Belgrano");
  expect(url.searchParams.get("localidad_censal")).toBe("Junín de los Andes");
});

it("pide dos calles antes de consultar el servicio", async () => {
  const fetchGeoRef = vi.fn();
  vi.stubGlobal("fetch", fetchGeoRef);

  await expect(lookupAirportIntersection("San Martín")).rejects.toMatchObject({ code: "INVALID_INTERSECTION" });
  expect(fetchGeoRef).not.toHaveBeenCalled();
});
