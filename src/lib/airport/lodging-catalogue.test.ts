import { afterEach, describe, expect, it, vi } from "vitest";
import catalogue from "./data/sma-lodgings.json";
import { catalogueLodgings, complementaryLodgings, findMunicipalLodgings, municipalLodgings, suggestMunicipalLodgings, unlistedLodgings, withMunicipalLodgings } from "./lodging-catalogue";
import complementary from "./data/sma-lodgings-complementary.json";
import { normalizePlaceText } from "./place-search-area";
import { suggestAirportPlaces } from "./place-suggestions";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("importa el directorio completo sin duplicados ni datos esenciales faltantes", () => {
  expect(municipalLodgings).toHaveLength(catalogue.reportedCount);
  expect(new Set(municipalLodgings.map((place) => place.id)).size).toBe(catalogue.reportedCount);
  for (const place of municipalLodgings) {
    for (const field of [place.id, place.name, place.type, place.zone, place.address]) expect(field.trim()).not.toBe("");
    expect(place.sourceUrl).toBe(`https://sanmartindelosandes.gob.ar/ver-alojamiento/?id=${place.id}`);
  }
});

it.each(municipalLodgings)("encuentra $name ($id) por nombre, sin tildes y con su tipo", (place) => {
  for (const query of [place.name, normalizePlaceText(place.name), `${place.type} ${place.name}`, `${place.name}, San Martín de los Andes`]) {
    expect(findMunicipalLodgings(query).map((result) => result.id), query).toContain(place.id);
  }
});

it("distingue los dos Esquiador y tolera un error de escritura", () => {
  for (const query of ["hotel del esquiador", "hote del esquiador", "esquiadr", "Esquia"]) {
    expect(findMunicipalLodgings(query).map((place) => place.id)).toEqual(expect.arrayContaining(["165", "185"]));
  }
  expect(findMunicipalLodgings("Hostal del Esquiador")[0].address).toBe("Cnel. Rohde 975");
  expect(findMunicipalLodgings("Del Viejo Esquiador")[0].address).toBe("Av. San Martín 1242");
});

it("no mezcla localidades explícitas ni inventa coordenadas", () => {
  expect(findMunicipalLodgings("Esquiador, Junín de los Andes")).toEqual([]);
  expect(findMunicipalLodgings("Esquiador, Centro")).toHaveLength(2);
  expect(findMunicipalLodgings("zzzzzzzzzz")).toEqual([]);
  expect(findMunicipalLodgings("es")).toEqual([]);
  expect(suggestMunicipalLodgings("esquiador")).toEqual([
    expect.objectContaining({ point: expect.any(Array), precision: "exact", source: "municipal", approximate: true }),
    expect.objectContaining({ point: expect.any(Array), precision: "exact", source: "municipal", approximate: true })
  ]);
});

it("acepta abreviaturas habituales de tipos de alojamiento", () => {
  expect(findMunicipalLodgings("depto Silvia")[0].name).toBe("Departamento Silvia");
  expect(findMunicipalLodgings("aparthotel Agua Escondida")[0].name).toBe("Agua Escondida");
});

it("encuentra Lugar del Sol por nombre, abreviatura y dirección con el marcador del complejo", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  vi.stubEnv("AIRPORT_PHOTON_URL", "");
  for (const query of ["Cab Lugar del sol", "Cab. Lugar del Sol", "Lugar del Sol", "Cabañas Lugar del Sol, SMA", "Antu Hue 401"]) {
    const results = await suggestAirportPlaces(query, new AbortController().signal);
    expect(results[0], query).toMatchObject({
      lodgingId: "local-lugar-del-sol", source: "establishment", label: expect.stringContaining("Antu Hue 401"),
      point: [-40.1632691, -71.3535194], locationMatch: "establishment"
    });
  }
  expect(findMunicipalLodgings("Cab Lugar del sol, Junín de los Andes")).toEqual([]);
});

it("lista todas las cabañas del catálogo y las encuentra por nombre abreviado", () => {
  const cabins = catalogueLodgings.filter(({ type }) => type === "Cabañas");
  const ids = cabins.map(({ id }) => id).sort();
  for (const query of ["Cab.", "cabañas en SMA", "Cabañas, San Martín de los Andes"]) {
    expect(findMunicipalLodgings(query).map(({ id }) => id).sort()).toEqual(ids);
  }
  for (const { name, id } of cabins) {
    expect(findMunicipalLodgings(`Cab. ${name}`).map((entry) => entry.id), name).toContain(id);
  }
});

it("mantiene las opciones del catálogo cuando el proveedor está caído", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  const results = await suggestAirportPlaces("esquiador", new AbortController().signal);
  expect(results).toHaveLength(2);
  expect(results.every((place) => place.source === "municipal")).toBe(true);
});

it("permite buscar y seleccionar todo el catálogo precargado aunque fallen los proveedores", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  const matches = await suggestAirportPlaces("alojamientos en SMA", new AbortController().signal);
  const ids = catalogueLodgings.map(({ id }) => id).sort();
  expect(new Set(ids).size).toBe(ids.length);
  expect(matches.map(({ lodgingId }) => lodgingId).sort()).toEqual(ids);
  for (const place of catalogueLodgings) {
    expect(findMunicipalLodgings(place.name).some(({ id }) => id === place.id), place.name).toBe(true);
  }
  expect(findMunicipalLodgings("Alhue Patagonia Hostel")[0].id).toBe("46");
  expect(findMunicipalLodgings("Alhue (del Arte)")[0].id).toBe("46");
  expect(matches.filter(({ lodgingId }) => lodgingId === "39")).toHaveLength(1);
  expect(suggestMunicipalLodgings("Pailacura")[0]).toMatchObject({ point: null, precision: "none" });
  expect(suggestMunicipalLodgings("Cabañas Casilda")[0]).toMatchObject({ source: "osm", point: expect.any(Array) });
});

it("no oculta un error del proveedor si tampoco hay coincidencia municipal", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  await expect(suggestAirportPlaces("zzzzzzzzzz", new AbortController().signal)).rejects.toThrow();
});

it("no duplica el catálogo devuelto por la API y conserva el punto del proveedor", () => {
  const resolved = { label: "Hotel el Viejo Esquiador, Avenida San Martín 1242", source: "photon" as const, point: [-40.15, -71.34] as [number, number], approximate: false, precision: "exact" as const };
  const results = withMunicipalLodgings("esquiador", [...suggestMunicipalLodgings("esquiador"), resolved]);
  expect(results).toHaveLength(3);
  expect(results).toContainEqual(resolved);
  expect(results[0].source).toBe("municipal");
  expect("point" in results[0] && results[0].point).not.toBeNull();
});

it("descarta una búsqueda cancelada", async () => {
  const controller = new AbortController();
  controller.abort();
  expect(await suggestAirportPlaces("esquiador", controller.signal)).toEqual([]);
});

it("no prioriza una calle homónima como si fuera un alojamiento", () => {
  const street = { label: "Las Retamas 1, San Martín de los Andes", source: "georef", precision: "interpolated" };
  expect(withMunicipalLodgings("Las Retamas 1", [street])[0].source).toBe("municipal");
});


it("encuentra Hotel Paraíso Casa de Montaña con su marcador y conserva las fichas de Paraíso I, II y III", () => {
  for (const query of ["Hotel Paraíso Casa de Montaña", "paraiso casa de montana", "Hotel Paraíso", "Paraiso"]) {
    expect(suggestMunicipalLodgings(query)[0]).toMatchObject({
      lodgingId: "188", label: expect.stringContaining("Hotel Paraíso Casa de Montaña, PJE. DEL PARAISO 180"),
      point: [-40.1509743, -71.3353727]
    });
  }
  for (const name of ["Paraíso I", "Paraíso II", "Paraíso III"]) {
    expect(findMunicipalLodgings(name)[0].name).toBe(name);
  }
});

it("reconoce el nombre comercial Turismo Patagonia sin confundirlo con Patagonia Plaza", () => {
  for (const query of ["Hotel Turismo Patagonia", "Turismo Patagonia", "Hotel Turismo Pat", "hotel turismo patagnia"]) {
    const [result] = suggestMunicipalLodgings(query);
    expect(result).toMatchObject({ lodgingId: "183", point: expect.any(Array), locationMatch: "establishment" });
    expect(result.label).toContain("Turismo,");
  }
  expect(suggestMunicipalLodgings("Hotel Turismo Patagonia, Junín de los Andes")).toEqual([]);
  expect(findMunicipalLodgings("Patagonia Plaza")[0].id).toBe("1");
});
/**
 * Buscar por tipo. El cliente lo pidió así: «no me trae casi ningún alojamiento» y «hoteles en
 * general tiene que estar más fino». Antes `cabanas`, `apart`, `hosterias` estaban en `ignoredWords`,
 * la consulta quedaba sin palabras de nombre y devolvía 0 fichas del directorio. Ahora un tipo sólo
 * devuelve la categoría completa, y un tipo con nombre («cabañas ñire») exige las dos cosas.
 */
it.each([
  ["cabañas", "Cabañas"],
  ["apart", "Apart Hoteles"],
  ["hosterías", "Hosterias"]
])("buscar «%s» devuelve la categoría completa del directorio", (query, type) => {
  const found = findMunicipalLodgings(query, 8);
  expect(found.map(place => place.id).sort()).toEqual(catalogueLodgings.filter(place => place.type === type).map(place => place.id).sort());
  expect(found.every((place) => place.type === type)).toBe(true);
});
it("buscar por tipo con nombre exige el nombre y no filtra por la categoría equivocada", () => {
  expect(findMunicipalLodgings("hotel del esquiador").map((place) => place.id)).toContain("165");
  // «nqn-las-elcira» (catálogo complementario, Cabañas) entra como semejanza de una letra; la ficha
  // municipal exacta va primero.
  expect(findMunicipalLodgings("cabañas elvira").map((place) => place.id)).toContain("374");
  expect(findMunicipalLodgings("cabañas elvira")[0].id).toBe("374");
  expect(findMunicipalLodgings("cabañas ñire").map(place => place.name)).toContain("Cabaña Club de Campo Los Ñires");
  expect(findMunicipalLodgings("cabañas nombre inexistente zzzz")).toEqual([]);
});

describe("catálogo complementario", () => {
  it("no duplica ni reemplaza el padrón municipal", () => {
    const municipalIds = new Set(municipalLodgings.map(({ id }) => id));
    const ids = complementaryLodgings.map(({ id }) => id);
    expect(complementaryLodgings).toHaveLength(complementary.lodgings.length);
    expect(new Set(ids).size).toBe(ids.length);
    for (const place of complementaryLodgings) {
      expect(municipalIds.has(place.id)).toBe(false);
      expect(place.id).toMatch(/^(?:sma-\d{1,8}|nqn-[a-z0-9]+(?:-[a-z0-9]+)*)$/);
      for (const field of [place.name, place.type, place.zone, place.address, place.zoneBasis]) expect(field.trim()).not.toBe("");
      expect(new URL(place.registry.url).hostname).toBe("turismo.neuquen.gob.ar");
      if (place.id.startsWith("sma-")) {
        expect(place.municipalId).toBe(place.id.slice(4));
        expect(municipalIds.has(place.municipalId!)).toBe(false);
        expect(place.sourceUrl).toBe(`https://sanmartindelosandes.gob.ar/ver-alojamiento/?id=${place.municipalId}`);
      } else {
        expect(place.municipalId).toBeNull();
        expect(place.sourceUrl).toBe(place.registry.url);
      }
    }
  });

  it("descarta la ficha complementaria cuando el padrón la vuelve a listar", () => {
    const entries = [{ id: "sma-170", municipalId: "170" }, { id: "nqn-terra-alta", municipalId: null }];
    expect(unlistedLodgings(entries, new Set(["170"])).map(({ id }) => id)).toEqual(["nqn-terra-alta"]);
  });

  it.each(complementaryLodgings)("encuentra $name ($id) por nombre, sin tildes, con la localidad y con su zona", (place) => {
    for (const query of [place.name, normalizePlaceText(place.name), `${place.name}, San Martín de los Andes`, `${place.name}, ${place.zone}`]) {
      expect(findMunicipalLodgings(query).map((result) => result.id), query).toContain(place.id);
    }
  });

  it("distingue nombres parecidos y domicilios compartidos", () => {
    expect(findMunicipalLodgings("Hostal del Lago")[0].id).toBe("nqn-hostal-del-lago");
    expect(findMunicipalLodgings("Hostal del Esquiador")[0].id).toBe("165");
    expect(findMunicipalLodgings("Las Lengas")[0].id).toBe("sma-170");
    expect(findMunicipalLodgings("Peumayen")[0].address).toBe("Perito Moreno 1797");
    expect(findMunicipalLodgings("Antuen").map(({ id }) => id)).not.toContain("sma-106");
    expect(findMunicipalLodgings("Terra Alta, Junín de los Andes")).toEqual([]);
  });

});

/**
 * Toda palabra de tipo tiene que devolver la categoría completa, en singular y en plural. La lista
 * de palabras ignoradas se escribe a mano y se olvidó de «hostales», «alquileres» y «temporarios»:
 * quedaban como palabras de nombre, no puntuaban contra ninguna ficha y devolvían 0 — el cliente
 * escribía «hostales» y no encontraba nada, con «hostal» funcionando.
 */
it.each([
  ["hostal", "hostales", "Hosterias"],
  ["alquiler", "alquileres", "Alquiler Turístico Temporario"],
  ["temporario", "temporarios", "Alquiler Turístico Temporario"],
  ["hotel", "hoteles", "Hotel"],
  ["cabana", "cabanas", "Cabañas"]
])("«%s» y «%s» devuelven la misma categoría (%s), sin importar el número", (singular, plural, type) => {
  const uno = findMunicipalLodgings(singular);
  const varios = findMunicipalLodgings(plural);
  expect(varios.length).toBeGreaterThan(0);
  expect(varios.every((place) => place.type === type)).toBe(true);
  expect(varios.map((place) => place.id).sort()).toEqual(uno.map((place) => place.id).sort());
});
