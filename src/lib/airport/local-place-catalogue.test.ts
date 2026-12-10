import { afterEach, expect, it, vi } from "vitest";
import data from "./data/sma-places.json";
import fishing from "./data/sma-fishing-lodgings.json";
import { localStreetCount, localStreetOptions, suggestLocalPlaces } from "./local-place-catalogue";
import { suggestAirportPlaces, suggestProviderAirportPlaces } from "./place-suggestions";
import { findMunicipalLodgings } from "./lodging-catalogue";
import { getVerifiedLodgingLocation } from "./lodging-locations";
import { resolveMunicipalLodging } from "./lodging-address";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("resuelve todos los domicilios relevados y conserva sus coordenadas sin consultar un proveedor", async () => {
  const provider = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", provider);
  for (const entry of data.addresses) {
    const query = `${entry.street} ${entry.number}`;
    const matches = await suggestAirportPlaces(query, new AbortController().signal, "private");
    expect(matches.some(match => match.coordinateSourceUrl === `https://www.openstreetmap.org/${entry.id}`
      && match.point?.[0] === entry.point[0] && match.point?.[1] === entry.point[1]), query).toBe(true);
  }
  expect(provider).not.toHaveBeenCalled();
});

it("permite buscar las calles precargadas y distingue las dos Koessler", () => {
  expect(localStreetCount).toBeGreaterThan(550);
  for (const name of Object.keys(data.streets)) expect(localStreetOptions(name).length, name).toBeGreaterThan(0);
  expect(localStreetOptions("koessler").map(street => street.name)).toEqual(["Av Rodolfo Koessler", "Bertha Koessler"]);
});

it("conserva las alturas aproximadas y exige identificar la entrada cuando sólo se conoce la calle", () => {
  expect(suggestLocalPlaces("Elordi 745")[0]).toMatchObject({ precision: "interpolated", approximate: true });
  expect(suggestLocalPlaces("Belgrano 9999")[0]).toMatchObject({ precision: "street", approximate: true, detail: expect.stringContaining("sin verificar") });
  expect(suggestLocalPlaces("Calle Ficticia 123")).toEqual([]);
  expect(suggestLocalPlaces("Eduardo Elordi 456, Junín de los Andes")).toEqual([]);
  expect(suggestLocalPlaces("Perito Moreno y Los Robles")).toEqual([]);
});

it.each(["River Ranch", "Patagonia River Ranch", "The River Ranch by PRG", "Rive Ranch", "PRG", "PRG River Ranch", "Patagonia River Ranch Lodge"])("encuentra el lodge local por %s incluso sin geocodificador", async query => {
  const provider = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", provider);
  const matches = await suggestAirportPlaces(query, new AbortController().signal, "private");
  expect(matches.length).toBeGreaterThanOrEqual(1);
  expect(matches[0]).toMatchObject({ lodgingId: "local-patagonia-river-ranch", source: "establishment",
    point: [-40.0917636, -70.9219849], precision: "interpolated", coordinateSourceUrl: "https://maps.app.goo.gl/SsZGPBSsTU7THC3h8" });
  expect(matches[0].label).toContain("Chimehuín");
  expect(matches[0].label).not.toMatch(/Australia|Nevada|Montana/);
  expect(provider).not.toHaveBeenCalled();
});

it("resuelve River Ranch en su marcador rural, sin confundirlo con la oficina, la localidad o el centro del visor", async () => {
  const provider = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", provider);
  const result = await resolveMunicipalLodging("local-patagonia-river-ranch", new AbortController().signal);
  expect(result?.point).toEqual([-40.0917636, -70.9219849]);
  expect(result?.point).not.toEqual([-40.1621542, -71.3555652]);
  expect(result?.point).not.toEqual([-39.945465, -71.06981]);
  expect(result?.point).not.toEqual([-40.0922131, -70.9254262]);
  expect(result?.point).not.toEqual([-39.733821, -71.1468448]);
  expect(result?.label).toContain("La Rinconada");
  expect(provider).not.toHaveBeenCalled();
});

it("distingue River Ranch de los dos establecimientos del Limay", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  for (const [query, id] of [["River Ranch", "local-patagonia-river-ranch"],
    ["Limay River Ranch", "local-limay-river-ranch"], ["Limay River Lodge", "local-limay-river-lodge"]]) {
    const matches = await suggestAirportPlaces(query, new AbortController().signal, "private");
    expect(matches[0].lodgingId).toBe(id);
  }
  expect(findMunicipalLodgings("Pilolil")[0].zone).toBe("Pilo Lil, Neuquén");
  expect(findMunicipalLodgings("River Ranch, Australia")).toEqual([]);
});

it.each(["Limay River Ranch", "Limay Ranch", "La Limay River Ranch"])("ubica %s en el marcador del establecimiento", async query => {
  const provider = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", provider);
  const matches = await suggestAirportPlaces(query, new AbortController().signal, "private");
  expect(matches[0]).toMatchObject({ lodgingId: "local-limay-river-ranch", source: "establishment",
    point: [-39.882065, -69.8114461], precision: "interpolated", coordinateSourceUrl: "https://maps.app.goo.gl/YjWG4E6uKSZtRE6N8" });
  expect(provider).not.toHaveBeenCalled();
});

it("ofrece y resuelve todos los lodges verificados sin inventar una ubicación", async () => {
  const provider = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", provider);
  const listed = findMunicipalLodgings("lodges de pesca");
  expect(listed.map(entry => entry.id).sort()).toEqual(fishing.lodgings.map(entry => entry.id).sort());
  for (const entry of fishing.lodgings) {
    const match = await resolveMunicipalLodging(entry.id, new AbortController().signal);
    const reference = getVerifiedLodgingLocation(entry);
    expect(match?.lodgingId).toBe(entry.id);
    expect(match?.point).toEqual(reference?.point ?? ("point" in entry ? entry.point : null));
    expect(match?.precision).toBe(reference?.precision ?? ("point" in entry ? "interpolated" : "none"));
  }
  expect(provider).not.toHaveBeenCalled();
});

it("encuentra River House y lo ubica en su propio punto del río Chimehuín", async () => {
  const matches = await suggestAirportPlaces("River House Lodge", new AbortController().signal, "private");
  expect(matches[0]).toMatchObject({ lodgingId: "local-river-house", point: [-40.102115, -70.929315],
    precision: "exact", coordinateSourceUrl: "https://www.theriverhousegroup.com/river-house/" });
});

it("limita las búsquedas privadas a la región y descarta homónimos extranjeros del proveedor", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
  const provider = vi.fn().mockResolvedValue(Response.json({ features: [
    { geometry: { type: "Point", coordinates: [151, -24] }, properties: { name: "River Ranch", city: "Queensland" } },
    { geometry: { type: "Point", coordinates: [-71.1, -39.99] }, properties: { name: "River Ranch", city: "Junín de los Andes" } }
  ] }));
  vi.stubGlobal("fetch", provider);
  const matches = await suggestProviderAirportPlaces("River Ranch", new AbortController().signal, "private");
  expect(matches).toHaveLength(1);
  expect(matches[0].point).toEqual([-39.99, -71.1]);
  expect(provider.mock.calls[0][0].searchParams.get("bbox")).toBe("-72.2,-42.2,-67.4,-36");
});

it.each([
  ["Piedra del Aguila", "Piedra del Águila", [-40.05, -70.07778]],
  ["La represa", "Represa Piedra del Águila", [-40.19022, -69.99187]],
  ["Mirador Hidroeléctrica PDA", "Mirador de la represa de Piedra del Águila", [-40.17659, -69.98693]]
])("encuentra %s con su referencia regional aunque el proveedor esté caído", async (query, label, point) => {
  const provider = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", provider);
  const matches = await suggestAirportPlaces(query, new AbortController().signal, "private");
  expect(matches[0]).toMatchObject({ label, point, source: "reference", approximate: true });
  expect(provider).not.toHaveBeenCalled();
});

it("acepta destinos al este de Chapelco pero descarta un resultado mundial aunque el proveedor lo devuelva", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://api.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([
    { display_name: "Piedra del Águila, Neuquén", lat: "-40.05", lon: "-70.07778", type: "town" },
    { display_name: "Berlín, Alemania", lat: "52.52", lon: "13.40", type: "city" }
  ])));
  const matches = await suggestProviderAirportPlaces("Piedra", new AbortController().signal, "private");
  expect(matches).toMatchObject([{ label: "Piedra del Águila, Neuquén", approximate: true }]);
});
