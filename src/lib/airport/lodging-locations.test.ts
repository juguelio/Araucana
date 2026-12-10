import { expect, it } from "vitest";
import { catalogueLodgings, municipalLodgings, municipalLodgingSuggestion } from "./lodging-catalogue";
import { getVerifiedLodgingLocation, verifiedLodgingLocations } from "./lodging-locations";

it.each(catalogueLodgings)("selecciona $name ($id) con su referencia y precisión, incluso sin red", (lodging) => {
  const suggestion = municipalLodgingSuggestion(lodging);
  const location = getVerifiedLodgingLocation(lodging);
  expect(suggestion.lodgingId).toBe(lodging.id);
  expect(suggestion.approximate).toBe(true);
  if (location) {
    expect(suggestion).toMatchObject({ point: location.point, precision: location.precision,
      locationMatch: location.locationMatch, coordinateSourceUrl: location.sourceUrl });
    expect(location.point).toHaveLength(2);
    expect(location.point.every(Number.isFinite)).toBe(true);
    expect(location.evidence.length).toBeGreaterThan(20);
    expect(new URL(location.sourceUrl).protocol).toBe("https:");
    expect(location.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  } else if (lodging.source === "directory") {
    expect(suggestion).toMatchObject({ source: "directory", point: lodging.point ?? null,
      precision: lodging.point ? "interpolated" : "none", coordinateSourceUrl: lodging.sourceUrl });
    if (lodging.point) {
      expect(lodging.point).toHaveLength(2);
      expect(lodging.point.every(Number.isFinite)).toBe(true);
    }
  } else if (lodging.id.startsWith("osm-")) {
    expect(suggestion).toMatchObject({ source: "osm", point: lodging.point, precision: "interpolated",
      locationMatch: "establishment", coordinateSourceUrl: lodging.sourceUrl });
    expect(suggestion.point).toHaveLength(2);
    expect(suggestion.point?.every(Number.isFinite)).toBe(true);
  } else if (lodging.id.startsWith("local-") && lodging.point && lodging.coordinateSourceUrl) {
    expect(suggestion).toMatchObject({ source: "establishment", point: lodging.point, precision: "interpolated",
      locationMatch: "establishment", coordinateSourceUrl: lodging.coordinateSourceUrl });
    expect(lodging.point).toHaveLength(2);
    expect(lodging.point.every(Number.isFinite)).toBe(true);
  } else {
    expect(suggestion.point).toBeNull();
    expect(suggestion.precision).toBe("none");
  }
});

it("no reutiliza la referencia cuando cambia el nombre o domicilio municipal", () => {
  const place = municipalLodgings.find((entry) => entry.id === "165")!;
  expect(getVerifiedLodgingLocation(place)).not.toBeNull();
  expect(getVerifiedLodgingLocation({ ...place, address: "Otra calle 975" })).toBeNull();
  expect(getVerifiedLodgingLocation({ ...place, name: "Otro hotel" })).toBeNull();
  expect(getVerifiedLodgingLocation({ ...place, id: "inexistente" })).toBeNull();
});

it("no transforma referencias de calle o zona en establecimientos exactos", () => {
  for (const id of ["225", "366"]) {
    expect(verifiedLodgingLocations[id]).toMatchObject({ precision: "street", locationMatch: "address" });
  }
  // Temporada pasó a establecimiento por el marcador con su nombre en el mismo pasaje; la altura difiere entre fuentes.
  expect(verifiedLodgingLocations["30"]).toMatchObject({ precision: "exact", locationMatch: "establishment" });
  expect(verifiedLodgingLocations["30"].evidence).toContain("la altura difiere");
  expect(verifiedLodgingLocations["190"].evidence).toContain("977");
  expect(verifiedLodgingLocations["190"].point).not.toEqual(verifiedLodgingLocations["186"].point);
  expect(verifiedLodgingLocations["343"].point[0]).toBeGreaterThan(-40);
});

it("distingue los dos polígonos de camping de Lago Espejo Chico", () => {
  const norte = verifiedLodgingLocations["351"];
  const sur = verifiedLodgingLocations["354"];
  expect(norte).toMatchObject({ precision: "interpolated", locationMatch: "establishment" });
  expect(sur).toMatchObject({ precision: "interpolated", locationMatch: "establishment" });
  expect(norte.point[0]).toBeGreaterThan(sur.point[0]);
});
