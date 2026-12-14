import { describe, expect, it } from "vitest";
import { airport, isChapelcoAirport, airportEndpoints, airportGroundBases, baseChoices, creatorHref, farePlace, matchingBases, matchingCreatorChoices, otherAirportBase, readCreatorPlace, routePlace, sanMartin, serviceKey, specialAirportRoute } from "./creator-places";

const bases = baseChoices([
  { nombre: airport.name, salidas: 0 },
  { nombre: "San Martin de los Andes", salidas: 3 },
  { nombre: "Villa Traful", salidas: 1 },
  { nombre: "Acceso Chapelco", salidas: 1 },
  { nombre: "Río Hermoso", salidas: 1, point: [-40.316, -71.382] },
]);

describe("bases del creador de reservas", () => {
  it("reconoce los alias del aeropuerto sin confundir el cerro ni otras terminales", () => {
    for (const name of ["cpc", "C.P.C.", "Aeropuerto Chapelco", "Aeropuerto de Chapelco, Neuquén",
      "aeropuerto de san martin de los andes", "Aviador Carlos Campos", "SAZY"]) expect(isChapelcoAirport(name)).toBe(true);
    for (const name of ["SMA", "Cerro Chapelco", "Acceso Chapelco", "Aeropuerto de Bariloche", "Hotel CPC"]) {
      expect(isChapelcoAirport(name)).toBe(false);
    }
  });

  it("filtra las bases del recorrido por nombre, alias o terminal", () => {
    expect(matchingBases("sma", bases).map(p => p.nombre)).toEqual([sanMartin.name]);
    expect(matchingBases("terminal", bases).map(p => p.nombre)).toEqual([sanMartin.name, "Villa Traful"]);
    expect(matchingBases("CPC", bases).map(p => p.nombre)).toEqual([airport.name]);
    expect(matchingBases("rio h", bases).map(p => p.nombre)).toEqual(["Río Hermoso"]);
    for (const texto of ["Los Notros 195", "Hotel Paraíso", "Cab Lugar del Sol", "Temuco"]) {
      expect(matchingBases(texto, bases)).toEqual([]);
      expect(readCreatorPlace(texto, bases)).toBeUndefined();
    }
  });

  it("prioriza las bases habilitadas y ofrece un viaje especial para los demás lugares buscados", () => {
    expect(matchingCreatorChoices("", bases, bases)).toEqual(bases);
    const neuquen = { nombre: "Neuquén", salidas: 0 };
    expect(matchingCreatorChoices("nqn", bases, bases)[0]).toMatchObject({ nombre: neuquen.nombre, special: true });
    const options = matchingCreatorChoices("neuquen", [neuquen], bases);
    expect(options.map(({ nombre, special }) => [nombre, !!special])).toEqual([
      ["Neuquén", false], ["Aeropuerto de Neuquén", true]
    ]);
    expect(matchingCreatorChoices("río", [], bases)).toMatchObject([{ nombre: "Río Hermoso", special: true }]);
    expect(matchingCreatorChoices("neuquen", bases)).toEqual([]);
  });

  it("combina las variantes de la misma base y conserva el nombre que usa la salida", () => {
    expect(baseChoices(bases, [{ nombre: "SMA", salidas: 0 }])).toEqual(bases);
    expect(readCreatorPlace("SMA", bases)).toEqual(sanMartin);
    expect(farePlace(sanMartin, [{ nombre: "SMA", salidas: 1 }])).toBe("SMA");
    expect(routePlace("Acceso Chapelco").kind).toBe("stop");
  });

  it("ofrece las bases regionales para el traslado de Chapelco aunque no tengan salidas regulares", () => {
    const grounds = airportGroundBases(bases);
    expect(readCreatorPlace("Bariloche", grounds)?.name).toBe("San Carlos de Bariloche");
    for (const alias of ["SMA", "San Martin", "Terminal de Ómnibus de San Martín de los Andes"]) {
      expect(readCreatorPlace(alias, grounds)).toEqual(sanMartin);
    }
    expect(readCreatorPlace(otherAirportBase, grounds)?.point).toBeUndefined();
    expect(readCreatorPlace("CPC", grounds)).toBeUndefined();
    expect(readCreatorPlace("Hotel Paraíso", grounds)).toBeUndefined();
    expect(grounds.filter(place => place.nombre === "Villa Traful")).toHaveLength(1);
  });

  it("sólo usa Chapelco como aeropuerto del vuelo y conserva la parada privada elegida", () => {
    expect(specialAirportRoute("Cerro Chapelco", "Aeropuerto de Bariloche")).toBeUndefined();
    expect(specialAirportRoute("Aeropuerto de Bariloche", "Aeropuerto de Neuquén")).toBeUndefined();
    expect(specialAirportRoute("CPC", "Aeropuerto Chapelco")).toBeUndefined();
    expect(specialAirportRoute("CPC", "")).toBeUndefined();
    expect(specialAirportRoute("SMA", "CPC")).toEqual({ from: sanMartin, to: airport });
    const result = specialAirportRoute("CPC", "Hostería del lago", null, [-40.8, -71.6]);
    expect(result).toEqual({ from: airport, to: { kind: "private-stop", name: "Hostería del lago", point: [-40.8, -71.6] } });
  });

  it("en los enlaces antiguos sólo recupera una localidad que figure en el catálogo", () => {
    for (const kind of ["lodging", "address"]) {
      const legacy = { kind, name: "Los Notros 195", label: "Los Notros 195, San Martín de los Andes", point: [1, 2] };
      expect(readCreatorPlace(JSON.stringify({ ...legacy, locality: sanMartin.name }), bases)).toEqual(sanMartin);
      expect(readCreatorPlace(JSON.stringify(legacy), bases)).toBeUndefined();
      expect(readCreatorPlace(JSON.stringify({ ...legacy, locality: "Lugar inventado" }), bases)).toBeUndefined();
    }
    expect(readCreatorPlace(JSON.stringify({ kind: "stop", name: "Hotel Paraíso" }), bases)).toBeUndefined();
    expect(readCreatorPlace(JSON.stringify({ kind: "stop", name: "Río Hermoso", point: [1, 2] }), bases)?.point).toEqual([-40.316, -71.382]);
    expect(readCreatorPlace("{", bases)).toBeUndefined();
  });

  it("al volver a Aeropuerto completa el extremo libre y usa el sentido anterior si ambos están ocupados", () => {
    const rio = routePlace("Río Hermoso");
    const traful = routePlace("Villa Traful");
    expect(airportEndpoints(rio, undefined, "ARRIVAL")).toEqual({ from: rio, to: airport });
    expect(airportEndpoints(undefined, rio, "DEPARTURE")).toEqual({ from: airport, to: rio });
    expect(airportEndpoints(rio, traful, "ARRIVAL")).toEqual({ from: airport, to: traful });
    expect(airportEndpoints(rio, traful, "DEPARTURE")).toEqual({ from: rio, to: airport });
    expect(airportEndpoints(rio, traful)).toEqual({ from: rio, to: airport });
    expect(airportEndpoints(undefined, undefined, "ARRIVAL")).toEqual({ from: airport, to: sanMartin });
  });

  it("invierte el sentido recordado con el recorrido regular y descarta los datos del vuelo anterior", () => {
    const params = new URLSearchParams({ vuelo: "vuelo-anterior", tramos: "ida-y-vuelta", abrir: "vuelta", date: "2026-12-10" });
    const regular = new URL(creatorHref(params, { from: airport, to: sanMartin }, "regular"), "http://localhost").searchParams;
    const traful = routePlace("Villa Traful");
    const swapped = new URL(creatorHref(regular, { from: sanMartin, to: traful }, "regular", { swap: true }), "http://localhost").searchParams;
    expect(swapped.get("sentido")).toBe("DEPARTURE");
    const places = airportEndpoints(sanMartin, traful, swapped.get("sentido"));
    const restored = new URL(creatorHref(swapped, places, "aeropuerto"), "http://localhost").searchParams;
    expect(Object.fromEntries(restored)).toEqual({
      servicio: "aeropuerto", origenLugar: sanMartin.name, destinoLugar: airport.name, date: "2026-12-10"
    });
  });

  it("cambia de servicio conservando las bases, el día y la agencia", () => {
    const params = new URLSearchParams({ date: "2026-12-14", agencia: "Prueba", vuelo: "vuelo-viejo", tramos: "ida-y-vuelta" });
    const url = new URL(creatorHref(params, { from: airport }, "especial"), "http://localhost");
    expect(serviceKey(url.searchParams.get("servicio")!)).toBe("especial");
    expect(url.searchParams.get("origenLugar")).toBe(airport.name);
    expect(readCreatorPlace(url.searchParams.get("origenLugar")!, bases)).toEqual(airport);
    expect(url.searchParams.get("date")).toBe("2026-12-14");
    expect(url.searchParams.get("agencia")).toBe("Prueba");
    expect(url.searchParams.has("vuelo")).toBe(false);
    expect(url.searchParams.has("tramos")).toBe(false);
    expect(params.get("vuelo")).toBe("vuelo-viejo");
  });
});
