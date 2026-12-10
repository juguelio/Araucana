import { afterEach, expect, it, vi } from "vitest";
import osm from "./data/sma-osm-intersections.json";
import lines from "./data/sma-street-lines.json";
import { lookupAirportIntersection } from "./intersection-lookup";
import { distanciaMetros } from "./paihuen";

afterEach(() => vi.unstubAllGlobals());

it.each(["Alte. Brown y Cnel. Díaz", "Almte Brown y Cnel Diaz", "Cnel. Díaz y Alte. Brown"])("reconoce abreviaturas de la esquina %s sin red", async query => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);
  expect(await lookupAirportIntersection(query)).toContainEqual(expect.objectContaining({ point: [-40.162102, -71.355841] }));
  expect(fetchProvider).not.toHaveBeenCalled();
});

it("identifica el acceso privado a la Trampa de Peces desde la vía pública en ambos sentidos", async () => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);
  for (const street of ["Federico Graeff", "Teniente General Roca"]) {
    for (const query of [`Acceso Trampa de Peces y ${street}`, `${street} y Acceso Trampa de Peces`]) {
      expect(await lookupAirportIntersection(query)).toContainEqual(expect.objectContaining({
        point: [-40.1590616, -71.3606203], detail: "Acceso privado. Confirmá el ingreso."
      }));
    }
  }
  const publicCrossing = await lookupAirportIntersection("Federico Graeff y Teniente General Roca");
  expect(publicCrossing.every(place => !place.detail?.includes("privado"))).toBe(true);
  expect(fetchProvider).not.toHaveBeenCalled();
});

it("permite recorrer en ambos sentidos todas las esquinas del casco urbano de GeoRef y OSM", async () => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);
  const endpoints = new Map<string, Set<string>>();
  for (const [street, blocks] of Object.entries(lines.roads)) {
    for (const block of blocks) {
      for (const point of [block.slice(0, 2), block.slice(-2)]) {
        const key = point.join(",");
        if (!endpoints.has(key)) endpoints.set(key, new Set());
        endpoints.get(key)!.add(street);
      }
    }
  }
  const geo = Array.from(endpoints, ([key, names]) => ({ point: key.split(",").map(Number), streets: [...names] }));
  const lists = new Map<string, Awaited<ReturnType<typeof lookupAirportIntersection>>>();
  for (const { point: [lat, lng], streets } of [...geo, ...osm.nodes]) {
    if (streets.length < 2 || lat < -40.165 || lat > -40.145 || lng < -71.365 || lng > -71.333) continue;
    for (const first of streets) {
      if (!lists.has(first)) lists.set(first, await lookupAirportIntersection(`${first} y, Centro`));
      const near = (match: { point: [number, number] }) => distanciaMetros(match.point, [lat, lng]) < 25;
      expect(lists.get(first)!.some(near), `${first} en ${lat}, ${lng}`).toBe(true);
      for (const second of streets) {
        if (first === second) continue;
        const query = `${first} y ${second}, Centro`;
        expect((await lookupAirportIntersection(query)).some(near), query).toBe(true);
      }
    }
  }
  expect(lists.size).toBeGreaterThan(100);
  expect(fetchProvider).not.toHaveBeenCalled();
});

it.each([
  ["Cascada Chica y P. Moreno", [-40.1482335, -71.3355408]],
  ["Pto Moreno esq. Cnel Díaz", [-40.1570661, -71.3585253]],
  ["Perito Moreno y Tte. Cnel. Pérez", [-40.155354, -71.353355]],
  ["Av. San Martín y Paso del Centenario", [-40.1588615, -71.3568592]],
  ["Gral Roca y Paso del Centenario", [-40.1579107, -71.3573477]],
  ["Cap. Drury y José Calderón", [-40.152936, -71.353133]],
  ["San Martín y Belgrano, Centro, SMA", [-40.1565, -71.349663]]
])("resuelve «%s» en el casco urbano", async (query, point) => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);
  await expect(lookupAirportIntersection(query)).resolves.toMatchObject([{ point }]);
  expect(fetchProvider).not.toHaveBeenCalled();
});

it("ofrece las dos calles de un cruce triple y no inventa una conexión entre calles paralelas", async () => {
  vi.stubGlobal("fetch", vi.fn());
  const matches = await lookupAirportIntersection("Av. San Martín y");
  expect(matches.filter(({ label }) => /Koessler|Curruhuinca/.test(label))).toHaveLength(2);
  await expect(lookupAirportIntersection("Perito Moreno y San Martín, Centro")).resolves.toEqual([]);
});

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
