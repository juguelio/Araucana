import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetStreetPointCache, streetNameMatches, suggestAirportPlaces as suggestionsWithCatalogue, suggestProviderAirportPlaces as suggestAirportPlaces } from "./place-suggestions";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  resetStreetPointCache();
});

it.each(["Paris", "本町, 東京", "Av. Colón 1234, Santiago", "Alameda y Santa Rosa, Chile"])("busca mundialmente el texto literal «%s» sin consultar el aeropuerto", async (query) => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn().mockResolvedValue(Response.json([
    { display_name: "Place de Paris, Luxembourg", lat: "49.60", lon: "6.13" },
    { display_name: "Calle París, San Martín de los Andes", lat: "-40.15", lon: "-71.35" }
  ]));
  vi.stubGlobal("fetch", fetchProvider);
  const result = await suggestionsWithCatalogue(query, new AbortController().signal, "worldwide");
  expect(result.map(p => p.label)).toEqual(["Place de Paris, Luxembourg", "Calle París, San Martín de los Andes"]);
  expect(result[0].point).toEqual([49.60, 6.13]);
  expect(fetchProvider).toHaveBeenCalledOnce();
  const url = fetchProvider.mock.calls[0][0] as URL;
  expect(url.hostname).toBe("api.locationiq.com");
  expect(url.searchParams.get("q")).toBe(query);
  expect([...url.searchParams.keys()].sort()).toEqual(["accept-language", "key", "limit", "q"]);
});

it("sin clave de LocationIQ usa Photon, sin geo preferida y con país para distinguir homónimos", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "");
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/?bbox=1,2,3,4&lat=-40&lon=-71&countrycode=AR");
  const fetchProvider = vi.fn().mockResolvedValue(Response.json({ features: [
    { geometry: { type: "Point", coordinates: [-70.67, -33.45] }, properties: { name: "Santiago", city: "Santiago", state: "Región Metropolitana", country: "Chile", type: "city" } },
    { geometry: { type: "Point", coordinates: [-8.54, 42.88] }, properties: { name: "Santiago de Compostela", country: "España", type: "city" } },
    { geometry: { type: "Point", coordinates: [-70.61, -33.47] }, properties: { name: "Provincia de Santiago", country: "Chile", type: "county" } }
  ] }));
  vi.stubGlobal("fetch", fetchProvider);
  const matches = await suggestionsWithCatalogue("Santiago", new AbortController().signal, "worldwide");
  expect(matches).toMatchObject([
    { label: "Santiago, Región Metropolitana, Chile", point: [-33.45, -70.67], source: "photon" },
    { label: "Santiago de Compostela, España", point: [42.88, -8.54], source: "photon" },
    { label: "Provincia de Santiago, Chile", point: [-33.47, -70.61], precision: "interpolated", approximate: true }
  ]);
  expect([...(fetchProvider.mock.calls[0][0] as URL).searchParams.keys()].sort()).toEqual(["limit", "q"]);
});

it("consulta el Photon configurado ante un fallo comercial y respeta la respuesta vacía", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://api.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
  const fetchProvider = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ features: [] }));
  vi.stubGlobal("fetch", fetchProvider);
  // El padrón del aeropuerto sí conoce a Patagonia Plaza. No aporta una coincidencia a este modo.
  await expect(suggestionsWithCatalogue("Patagonia Plaza", new AbortController().signal, "worldwide")).resolves.toEqual([]);
  expect(fetchProvider.mock.calls.map(([url]) => url.hostname)).toEqual(["api.locationiq.com", "photon.test"]);
});

it("conserva los cruces de las dos calles conocidas como San Martín", async () => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);

  await expect(suggestionsWithCatalogue("San Martín y Belgrano", new AbortController().signal)).resolves.toMatchObject([
    { label: "Av San Martin y Belgrano, San Martín de los Andes", point: [-40.1565, -71.349663] },
    { label: "San Martin y Belgrano, San Martín de los Andes", point: [-40.073975, -71.32003] }
  ]);
  expect(fetchProvider).not.toHaveBeenCalled();
});

it("lista las esquinas de Perito Moreno y filtra la segunda calle sin pedirle datos a un proveedor", async () => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);
  const signal = new AbortController().signal;
  const matches = await suggestionsWithCatalogue("Perito Moreno y", signal);
  expect(matches.every(place => place.label.startsWith("Perito Moreno y ") && place.precision === "exact")).toBe(true);
  expect(matches.filter(place => place.label.includes("Ruta Provincial 48"))).toHaveLength(1);
  expect(matches.filter(place => place.label.includes("Fontanive"))).toMatchObject([
    { detail: "Cruce más al oeste", point: [-40.151774, -71.342725] },
    { detail: "Cruce más al este", point: [-40.151188, -71.340986] }
  ]);
  expect(matches.length).toBeGreaterThanOrEqual(25);
  await expect(suggestionsWithCatalogue("P. Moreno esq.", signal, "private")).resolves.toEqual(matches);
  await expect(suggestionsWithCatalogue("Perito Moreno y Los R", signal)).resolves.toMatchObject([
    { label: "Perito Moreno y Los Robles, San Martín de los Andes" },
    { label: "Perito Moreno y Los Rosales, San Martín de los Andes" }
  ]);
  await expect(suggestionsWithCatalogue("Los Robles y P. Mor", signal)).resolves.toMatchObject([
    { label: "Los Robles y Perito Moreno, San Martín de los Andes" }
  ]);
  expect(fetchProvider).not.toHaveBeenCalled();
});

it.each([
  ["los robles y perito moreno", "Los Robles y Perito Moreno"],
  ["P Moreno y Los Robles", "Perito Moreno y Los Robles"],
  ["esquina de P. Moreno y Los Robles", "Perito Moreno y Los Robles"],
  ["calle P. Moreno esquina con calle Los Robles, SMA", "Perito Moreno y Los Robles"],
  ["Los Robles esq. P. Moreno, San Martín de los Andes", "Los Robles y Perito Moreno"],
  ["P.Moreno&Los Robles", "Perito Moreno y Los Robles"]
])("ubica «%s» en el cruce del callejero local", async (query, corner) => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);
  await expect(suggestionsWithCatalogue(query, new AbortController().signal)).resolves.toEqual([{
    label: `${corner}, San Martín de los Andes`, point: [-40.151999, -71.343399],
    source: "georef", precision: "exact", approximate: false
  }]);
  expect(fetchProvider).not.toHaveBeenCalled();
});

it.each([
  ["Los Cipreses y Amancay", "Los Cipreses y Amancay"],
  ["amancay esquina con los cipreses, SMA", "Amancay y Los Cipreses"],
  ["Los Cipreses & Amancay", "Los Cipreses y Amancay"]
])("reconoce «%s» con el nombre local de Amancay y el nodo de la esquina", async (query, corner) => {
  const fetchProvider = vi.fn();
  vi.stubGlobal("fetch", fetchProvider);
  await expect(suggestionsWithCatalogue(query, new AbortController().signal)).resolves.toEqual([{
    label: `${corner}, San Martín de los Andes`, point: [-40.1528004, -71.3364862],
    source: "osm", coordinateSourceUrl: "https://www.openstreetmap.org/node/12506366503",
    precision: "exact", approximate: false
  }]);
  expect(fetchProvider).not.toHaveBeenCalled();
});

it("mantiene dos cruces cercanos cuando sólo uno de ellos ya figuraba en GeoRef", async () => {
  vi.stubGlobal("fetch", vi.fn());
  const matches = await suggestionsWithCatalogue("Los Notros y Los Cipreses", new AbortController().signal, "private");
  expect(matches.map(({ point }) => point)).toEqual([[-40.153003, -71.338271], [-40.1530229, -71.3385059]]);
});

it("prioriza la esquina verificada sobre un alojamiento con nombre parecido", async () => {
  vi.stubGlobal("fetch", vi.fn());
  const matches = await suggestionsWithCatalogue("Quela y Quiñe", new AbortController().signal);
  expect(matches[0]).toMatchObject({ label: "Quela y Quiñe, San Martín de los Andes", point: [-40.1186166, -71.2375405] });
  expect(matches.filter(place => place.source === "osm")).toHaveLength(1);
  expect(matches.some(place => place.label.startsWith("Quila Quina"))).toBe(true);
});

it("descarta un comercio sobre una sola de las calles y lo conserva al buscarlo por nombre", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const label = "Ma y Pa, Perito Moreno, San Martín de los Andes";
  vi.stubGlobal("fetch", vi.fn(async (url: URL) => Response.json(
    url.hostname === "apis.datos.gob.ar" ? { direcciones: [] } : [{ display_name: label, lat: -40.15, lon: -71.35 }]
  )));
  const signal = new AbortController().signal;
  await expect(suggestionsWithCatalogue("Perito Moreno y Calle Inexistente", signal)).resolves.toEqual([]);
  await expect(suggestionsWithCatalogue("Ma y Pa", signal)).resolves.toMatchObject([{ label }]);
});

it("mantiene ambos puntos si dos calles se cruzan más de una vez", async () => {
  vi.stubGlobal("fetch", vi.fn());
  const matches = await suggestionsWithCatalogue("Ailla y Quela", new AbortController().signal);
  expect(matches.map((place) => place.point)).toEqual([[-40.115615, -71.248088], [-40.116268, -71.245729]]);
});

it("busca barrios en Photon y devuelve latitud antes que longitud", async () => {
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  const fetchProvider = vi.fn().mockResolvedValue(Response.json({
    features: [{
      geometry: { type: "Point", coordinates: [-71.33, -40.14] },
      properties: { name: "El Arenal", city: "San Martín de los Andes", type: "district" }
    }]
  }));
  vi.stubGlobal("fetch", fetchProvider);

  await expect(suggestAirportPlaces("Barrio El Arenal", new AbortController().signal)).resolves.toEqual([
    { label: "El Arenal, San Martín de los Andes", point: [-40.14, -71.33], source: "photon", approximate: true, precision: "interpolated" }
  ]);
  expect(fetchProvider.mock.calls[0][0].searchParams.get("q")).toBe("El Arenal");
});

it("usa el autocompletado de LocationIQ si está configurado", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn().mockResolvedValue(Response.json([{
    display_name: "Patagonia Plaza Hotel, San Martín de los Andes",
    lat: "-40.1578774", lon: "-71.3547721", type: "hotel", class: "tourism"
  }]));
  vi.stubGlobal("fetch", fetchProvider);

  await expect(suggestAirportPlaces("Patagonia Plaza", new AbortController().signal)).resolves.toEqual([
    { isLodging: true, label: "Patagonia Plaza Hotel, San Martín de los Andes", point: [-40.1578774, -71.3547721], source: "locationiq", approximate: false, precision: "exact" }
  ]);
  const [url] = fetchProvider.mock.calls[0];
  expect(url.hostname + url.pathname).toBe("api.locationiq.com/v1/autocomplete");
  expect(url.searchParams.get("bounded")).toBe("1");
});

it("prioriza San Martín de los Andes sobre otras localidades", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([
    { display_name: "El Arenal, Junín de los Andes", lat: "-40.07", lon: "-71.1", type: "suburb" },
    { display_name: "El Arenal, Municipio de San Martín de los Andes", lat: "-40.14", lon: "-71.33", type: "suburb" }
  ])));

  const matches = await suggestAirportPlaces("El Arenal", new AbortController().signal);
  expect(matches.map((match) => match.label)).toEqual([
    "El Arenal, Municipio de San Martín de los Andes",
    "El Arenal, Junín de los Andes"
  ]);
});

it("busca Curruhinca 440 en San Martín y ofrece la calle oficial como referencia", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const unrelated = { display_name: "440, Avenida San Martín, San Martín de los Andes", lat: "-40.158", lon: "-71.355", class: "building" };
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json([unrelated]))
    .mockResolvedValueOnce(Response.json({ direcciones: [{
      calle: { nombre: "CACIQUE CURRUHUINCA" },
      altura: { valor: 440 },
      localidad_censal: { nombre: "San Martín de los Andes" },
      ubicacion: { lat: null, lon: null }
    }] }))
    .mockResolvedValueOnce(Response.json([unrelated, {
      display_name: "Cacique Curruhuinca, Cantera, San Martín de los Andes",
      lat: "-40.1539068", lon: "-71.3434156", class: "highway"
    }]));
  vi.stubGlobal("fetch", fetchProvider);

  await expect(suggestAirportPlaces("Curruhinca 440", new AbortController().signal)).resolves.toEqual([
    { label: "Cacique Curruhuinca 440, San Martín de los Andes", point: [-40.153962, -71.343371], source: "georef", coordinateSourceUrl: expect.stringContaining("/cuadras?"), approximate: true, precision: "street" }
  ]);
  expect(fetchProvider.mock.calls[0][0].searchParams.get("q")).toBe("Curruhinca 440, San Martín de los Andes");
  expect(fetchProvider.mock.calls[1][0].searchParams.get("localidad_censal")).toBe("San Martín de los Andes");
  expect(fetchProvider.mock.calls[2][0].searchParams.get("q")).toBe("Cacique Curruhuinca 440, San Martín de los Andes");
});

it("respeta una localidad indicada y conserva la coincidencia exacta de calle y altura", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const label = "440, Avenida San Martín, Junín de los Andes";
  const fetchProvider = vi.fn().mockResolvedValue(Response.json([
    { display_name: "440, Belgrano, Junín de los Andes", lat: "-40.07", lon: "-71.1" },
    { display_name: label, lat: "-40.08", lon: "-71.09" }
  ]));
  vi.stubGlobal("fetch", fetchProvider);

  await expect(suggestAirportPlaces("San Martín 440, Junín de los Andes", new AbortController().signal)).resolves.toEqual([
    { label, point: [-40.08, -71.09], source: "locationiq", approximate: false, precision: "exact" }
  ]);
  expect(fetchProvider).toHaveBeenCalledOnce();
  expect(fetchProvider.mock.calls[0][0].searchParams.get("q")).toBe("San Martín 440, Junín de los Andes");
});

it("ofrece el domicilio del nomenclador aunque ningún geocoder tenga las coordenadas", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ direcciones: [{
      calle: { nombre: "CALLE DE PRUEBA" },
      altura: { valor: 1686 },
      localidad_censal: { nombre: "San Martín de los Andes" },
      ubicacion: { lat: null, lon: null }
    }] }))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", fetchProvider);

  await expect(suggestAirportPlaces("prueba 1686", new AbortController().signal)).resolves.toEqual([
    { label: "Calle De Prueba 1686, San Martín de los Andes", point: null, source: "georef", approximate: true, precision: "none" }
  ]);
});

it("ancla el pin sobre la calle cuando el geocoder conoce el eje pero no la altura", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ direcciones: [{
      calle: { nombre: "AV DE PRUEBA" },
      altura: { valor: 1600 },
      localidad_censal: { nombre: "San Martín de los Andes" },
      ubicacion: { lat: null, lon: null }
    }] }))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([{
      lat: "-40.1535518",
      lon: "-71.3321884",
      display_name: "Avenida De Prueba, El Oasis, San Martín de los Andes, Neuquén, Argentina",
      class: "highway",
      type: "primary"
    }]));
  vi.stubGlobal("fetch", fetchProvider);

  const [suggestion] = await suggestAirportPlaces("av de prueba 1600", new AbortController().signal);
  expect(suggestion.label).toBe("Av De Prueba 1600, San Martín de los Andes");
  expect(suggestion.point).toEqual([-40.1535518, -71.3321884]);
  expect(suggestion.approximate).toBe(true);
  // la última consulta es la calle sola, sin la altura
  expect(fetchProvider.mock.calls.at(-1)?.[0].toString()).toContain("q=Av+De+Prueba");
});

it("usa OpenStreetMap cuando el geocoder comercial no devuelve la calle", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ direcciones: [{
      calle: { nombre: "AV DE PRUEBA" },
      altura: { valor: 1600 },
      localidad_censal: { nombre: "San Martín de los Andes" },
      ubicacion: { lat: null, lon: null }
    }] }))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([{ lat: "-40.1541652", lon: "-71.3417013", class: "highway", display_name: "Avenida De Prueba, San Martín de los Andes" }]));
  vi.stubGlobal("fetch", fetchProvider);

  const [suggestion] = await suggestAirportPlaces("av de prueba 1600", new AbortController().signal);
  expect(suggestion.point).toEqual([-40.1541652, -71.3417013]);
  expect(suggestion.label).toBe("Av De Prueba 1600, San Martín de los Andes");
  const url = fetchProvider.mock.calls.at(-1)?.[0] as URL;
  expect(url.hostname).toBe("nominatim.openstreetmap.org");
  expect((fetchProvider.mock.calls.at(-1)?.[1] as RequestInit).headers).toMatchObject({
    "User-Agent": expect.stringContaining("AraucanaViajes")
  });
});

it("encuentra Hostal del Esquiador aunque se busque como hotel y conserva nombre y dirección", async () => {
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json({ features: [] }))
    .mockResolvedValueOnce(Response.json({ features: [{
      geometry: { type: "Point", coordinates: [-71.35, -40.16] },
      properties: { name: "Hostal del Esquiador", street: "Coronel Rohde", housenumber: "975", city: "San Martín de los Andes", type: "house" }
    }] }));
  vi.stubGlobal("fetch", fetchProvider);
  const results = await suggestAirportPlaces("hote del esquiador", new AbortController().signal);
  expect(fetchProvider.mock.calls[1][0].searchParams.get("q")).toBe("esquiador");
  expect(results[0].label).toBe("Hostal del Esquiador, Coronel Rohde 975, San Martín de los Andes");
  expect(results[0].point).toEqual([-40.16, -71.35]);
});

it("mantiene la coincidencia de altura cuando Photon incluye el nombre del hotel", async () => {
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  const fetchProvider = vi.fn().mockResolvedValue(Response.json({ features: [{
    geometry: { type: "Point", coordinates: [-71.345, -40.154] },
    properties: { name: "Hotel el Viejo Esquiador", street: "Avenida San Martín", housenumber: "1242", city: "San Martín de los Andes", type: "house" }
  }] }));
  vi.stubGlobal("fetch", fetchProvider);
  const results = await suggestAirportPlaces("San Martín 1242", new AbortController().signal);
  expect(results[0].label).toBe("Hotel el Viejo Esquiador, Avenida San Martín 1242, San Martín de los Andes");
  expect(fetchProvider).toHaveBeenCalledOnce();
});

it("ubica la calle Núñez 139 como referencia cuando GeoRef reconoce la altura sin coordenadas", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ direcciones: [{
      calle: { nombre: "DOCTOR ERNESTO LUIS NUNEZ" },
      altura: { valor: 139 },
      localidad_censal: { nombre: "San Martín de los Andes" },
      ubicacion: { lat: null, lon: null }
    }] }))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", fetchProvider);

  const [match] = await suggestAirportPlaces("Luis Ernesto Núñez 139, San Martín de los Andes", new AbortController().signal);
  expect(match).toMatchObject({
    label: "Doctor Ernesto Luis Nunez 139, San Martín de los Andes",
    point: [-40.135793, -71.2972797],
    precision: "street",
    approximate: true,
    coordinateSourceUrl: "https://www.openstreetmap.org/way/169405015"
  });
  expect(fetchProvider.mock.calls[1][0].searchParams.get("direccion")).toBe("Doctor Ernesto Luis Núñez 139");
});

it("prueba el nombre que usa el mapa para recuperar la altura de Núñez antes de marcar la calle", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ direcciones: [{
      calle: { nombre: "DOCTOR ERNESTO LUIS NUNEZ" },
      altura: { valor: 139 },
      localidad_censal: { nombre: "San Martín de los Andes" },
      ubicacion: { lat: null, lon: null }
    }] }))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([{
      lat: "-40.13727434", lon: "-71.29521035",
      display_name: "139, Luis Ernesto Núñez, Parque La Cascada, San Martín de los Andes",
      class: "place", type: "house"
    }]));
  vi.stubGlobal("fetch", fetchProvider);

  const [match] = await suggestAirportPlaces("Doctor Ernesto Luis Nunez 139, San Martín de los Andes", new AbortController().signal);
  expect(match).toMatchObject({
    label: "Doctor Ernesto Luis Nunez 139, San Martín de los Andes",
    point: [-40.13727434, -71.29521035],
    precision: "interpolated",
    approximate: true
  });
});

it.each([
  ["Paseo de los Músicos 180", "street", [-40.104295, -71.312093]],
  ["Pasaje Ruca Ñire 32", "street", [-40.149697, -71.327366]],
  ["Perito Moreno 350", "interpolated", [-40.153381, -71.347504]],
  ["Perito Moreno 55", "street", [-40.152162, -71.343886]]
])("ubica %s con las cuadras locales aunque fallen los servicios", async (address, precision, point) => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  const matches = await suggestAirportPlaces(String(address), new AbortController().signal);
  expect(matches).toContainEqual(expect.objectContaining({ point, precision, approximate: true }));
});

it.each(["Belgrano 9999", "Perito Moreno 350, Junín de los Andes"])(
  "no asigna una cuadra local con nombre ambiguo o de otra ciudad a %s", async (address) => {
    vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
    vi.stubEnv("AIRPORT_GEOCODER_URL", "");
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json({ features: [], direcciones: [] })));
    expect(await suggestAirportPlaces(address, new AbortController().signal)).toEqual([]);
  }
);

it("descarta Mariano Moreno al pedir Perito Moreno aunque GeoRef sugiera ambas", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const direcciones = ["MARIANO MORENO", "PERITO MORENO"].map(nombre => ({
    calle: { nombre }, altura: { valor: 350 }, localidad_censal: { nombre: "San Martín de los Andes" },
    ubicacion: { lat: -40.15338, lon: -71.34750 }
  }));
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.json({ direcciones })));
  const matches = await suggestAirportPlaces("Perito Moreno 350", new AbortController().signal);
  expect(matches.map(match => match.label)).toEqual(["Perito Moreno 350, San Martín de los Andes"]);
});

it.each([
  ["Curruhinca", "CACIQUE CURRUHUINCA", true],
  ["Ingeniero White", "WHITE", true],
  ["Presidente Peron", "PERON", true],
  ["Fray Mamerto Esquiú", "MAMERTO ESQUIU", true],
  ["San Martín", "AVENIDA SAN MARTIN", true],
  ["Doctor Ficticio Perez", "TENIENTE CORONEL PEREZ", false],
  ["Belgrano", "MARIANO MORENO", false]
])("compara el nombre de la calle: %s vs %s → %s", (pedida, oficial, esperado) => {
  expect(streetNameMatches(String(pedida), String(oficial))).toBe(esperado);
});

it("no ofrece la calle homónima de GeoRef cuando el domicilio pedido no existe (#352)", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({ direcciones: [{
      calle: { nombre: "TENIENTE CORONEL PEREZ" },
      altura: { valor: 123 },
      localidad_censal: { nombre: "San Martín de los Andes" },
      ubicacion: { lat: -40.153399, lon: -71.354419 }
    }] }));
  vi.stubGlobal("fetch", fetchProvider);

  expect(await suggestAirportPlaces("Doctor Ficticio Perez 123", new AbortController().signal)).toEqual([]);
});

it("prefiere el punto del nomenclador antes que el interpolado del proveedor (#361)", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  const fetchProvider = vi.fn()
    .mockResolvedValueOnce(Response.json([{
      display_name: "440, Belgrano, San Martín de los Andes", lat: "-40.150", lon: "-71.350", class: "highway"
    }]))
    .mockResolvedValueOnce(Response.json({ direcciones: [{
      calle: { nombre: "BELGRANO" },
      altura: { valor: 440 },
      localidad_censal: { nombre: "San Martín de los Andes" },
      ubicacion: { lat: -40.1522, lon: -71.3439 }
    }] }));
  vi.stubGlobal("fetch", fetchProvider);

  const matches = await suggestAirportPlaces("Belgrano 440", new AbortController().signal);
  expect(matches).toHaveLength(1);
  expect(matches[0]).toMatchObject({ source: "georef", point: [-40.1522, -71.3439] });
});

it("usa la cuadra verificada de Belgrano 437 si el proveedor devuelve Villa Lolog", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json([{ display_name: "437, Belgrano, Villa Lolog", lat: "-40.05", lon: "-71.4" }]))
    .mockResolvedValueOnce(Response.json({ direcciones: [] })));
  const label = "Belgrano 437, San Martín de los Andes";
  await expect(suggestAirportPlaces(label, new AbortController().signal)).resolves.toEqual([
    { label, source: "municipal", precision: "street", approximate: true, point: [-40.1528451, -71.3513691] }
  ]);
});

it("busca destinos privados más allá de la zona del traslado compartido", async () => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "");
  vi.stubEnv("AIRPORT_PHOTON_URL", "https://photon.test/api/");
  const provider = vi.fn().mockImplementation(async () => Response.json({ features: [{
    geometry: { type: "Point", coordinates: [-71.4, -40.65] },
    properties: { name: "Villa Traful", type: "village" }
  }] }));
  vi.stubGlobal("fetch", provider);
  const signal = new AbortController().signal;
  const matches = await suggestAirportPlaces("Villa Traful", signal, "private");
  expect(matches[0].point).toEqual([-40.65, -71.4]);
  expect(provider.mock.calls[0][0].searchParams.get("bbox")).toBe("-71.85,-40.9,-70.4,-39.1");
  await suggestAirportPlaces("Villa Traful", signal);
  expect(provider.mock.calls[1][0].searchParams.has("bbox")).toBe(true);
});

it.each([
  ["Elordi 421", "place"],
  ["421, Eduardo Elordi", "place"],
  ["421, Eduardo Elordi, Sarmiento, Centro, San Martín de los Andes, Departamento Lácar, Neuquén, 8370, Argentina", "building"]
])("ubica %s sobre su cuadra aunque el proveedor devuelva un pin en otra calle (%s)", async (query, clase) => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json([{
    display_name: "421, Eduardo Elordi, Sarmiento, Centro, San Martín de los Andes",
    lat: "-40.15271485", lon: "-71.3516065", class: clase, type: "house"
  }])));
  const matches = await suggestionsWithCatalogue(query, new AbortController().signal);
  expect(matches).toHaveLength(1);
  const [match] = matches;
  expect(match).toMatchObject({ label: "Eduardo Elordi 421, San Martín de los Andes", source: "osm",
    approximate: true, precision: "interpolated", coordinateSourceUrl: "https://www.openstreetmap.org/way/451965838" });
  expect(match.point![0]).toBeCloseTo(-40.15228, 4);
  expect(match.point![1]).toBeCloseTo(-71.35026, 4);
});

it.each([
  "421, Eduardo Elordi, Centro, San Martín de los Andes",
  "Eduardo Elordi 421, Sarmiento, Centro, San Martín de los Andes"
])("conserva la puerta y normaliza la etiqueta si la cuadra coincide: %s", async label => {
  vi.stubEnv("AIRPORT_GEOCODER_URL", "https://us1.locationiq.com/v1/search");
  vi.stubEnv("AIRPORT_GEOCODER_KEY", "test-key");
  vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json([{
    display_name: label,
    lat: "-40.15229", lon: "-71.35029", class: "building"
  }])));
  const [match] = await suggestAirportPlaces("Eduardo Elordi 421", new AbortController().signal);
  expect(match).toMatchObject({ label: "Eduardo Elordi 421, San Martín de los Andes", source: "locationiq",
    point: [-40.15229, -71.35029], approximate: false });
});

it("distingue las alturas de las dos órdenes cuando el proveedor no tiene el domicilio", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  for (const [address, lat, lon] of [
    ["Elordi 745", -40.15556, -71.34871],
    ["Av. Rodolfo Koessler 2049", -40.15362, -71.33317],
    ["Av. Rodolfo Koessler 2247", -40.15359, -71.33117]
  ] as const) {
    const [match] = await suggestAirportPlaces(address, new AbortController().signal);
    expect(match.precision).toBe("interpolated");
    expect(match.point![0]).toBeCloseTo(lat, 4);
    expect(match.point![1]).toBeCloseTo(lon, 4);
  }
});
