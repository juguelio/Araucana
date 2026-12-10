import { afterEach, expect, it, vi } from "vitest";
import data from "./data/sma-lodgings-additional.json";
import { catalogueLodgings, findMunicipalLodgings, municipalLodgingSuggestion, suggestMunicipalLodgings } from "./lodging-catalogue";
import { resolveMunicipalLodging } from "./lodging-address";
import { getVerifiedLodgingLocation } from "./lodging-locations";

afterEach(() => vi.unstubAllGlobals());

it("permite encontrar y elegir cada ficha adicional con la precisión de su fuente sin consultar proveedores", async () => {
  const fetchProvider = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", fetchProvider);
  expect(data.reviewedCount).toBe(data.listedCount);
  expect(new Set(catalogueLodgings.map(row => row.id)).size).toBe(catalogueLodgings.length);
  for (const lodging of data.lodgings) {
    expect(findMunicipalLodgings(lodging.name).some(row => row.id === lodging.id), lodging.name).toBe(true);
    const entry = catalogueLodgings.find(row => row.id === lodging.id)!;
    const suggestion = municipalLodgingSuggestion(entry);
    const reference = getVerifiedLodgingLocation(lodging);
    expect(suggestion).toMatchObject({ lodgingId: lodging.id, source: "directory", point: reference?.point ?? lodging.point,
      approximate: true, precision: reference?.precision ?? (lodging.point ? "interpolated" : "none"),
      coordinateSourceUrl: reference?.sourceUrl ?? lodging.sourceUrl });
    if (suggestion?.point) {
      expect(await resolveMunicipalLodging(lodging.id, new AbortController().signal)).toEqual(suggestion);
      expect(suggestion.point[0]).toBeGreaterThan(-40.85);
      expect(suggestion.point[0]).toBeLessThan(-39.7);
      expect(suggestion.point[1]).toBeGreaterThan(-71.9);
      expect(suggestion.point[1]).toBeLessThan(-70.7);
    }
  }
  expect(fetchProvider).not.toHaveBeenCalled();
});

it("muestra el marcador del hotel La Cheminée aunque la ficha de la guía no tenga coordenadas", async () => {
  const matches = suggestMunicipalLodgings("Hotel & Spa La Cheminée");
  const entry = matches.find(match => match.lodgingId === "local-wa-b6b0bf85b5c8");
  expect(entry).toMatchObject({ point: [-40.1567806, -71.3542671], precision: "exact", source: "directory" });
  expect(await resolveMunicipalLodging("local-wa-b6b0bf85b5c8", new AbortController().signal)).toEqual(entry);
});

it("conserva las referencias revisadas al buscar por el nombre comercial de la guía", () => {
  for (const [query, id] of [["Hostería Antares Patagonia by Visionnaire", "176"], ["Amonite Apart y Spa", "11"],
    ["Hotel Caupolican by Visionnaire", "184"]]) {
    const lodging = catalogueLodgings.find(entry => entry.id === id)!;
    const matches = suggestMunicipalLodgings(query);
    expect(matches.some(match => match.lodgingId === id), query).toBe(true);
    expect(matches.find(match => match.lodgingId === id)?.point).toEqual(getVerifiedLodgingLocation(lodging)?.point);
  }
});

it("mantiene separados los alojamientos homónimos de Meliquina y del centro", () => {
  const montanes = findMunicipalLodgings("El Montañes");
  expect(montanes.some(entry => entry.id === "127" && entry.address === "Av. Koessler 1522")).toBe(true);
  expect(montanes.some(entry => entry.id.startsWith("local-wa-") && entry.address === "Villa Lago Meliquina")).toBe(true);
  const cumelen = findMunicipalLodgings("Cumelen");
  expect(cumelen.some(entry => entry.address === "Elordi 931")).toBe(true);
  expect(cumelen.some(entry => entry.address === "Villa Lago Meliquina")).toBe(true);
  expect(findMunicipalLodgings("Raíz Sureña, Madrid")).toEqual([]);
});

it("avisa cuando una ficha municipal ya no existe y cuando la guía tiene coordenadas inválidas", () => {
  const nova = catalogueLodgings.find(entry => entry.id === "231")!;
  expect(municipalLodgingSuggestion(nova).detail).toContain("Ficha municipal no disponible");
  const miralejos = catalogueLodgings.find(entry => entry.id === "local-wa-42210")!;
  expect(municipalLodgingSuggestion(miralejos)).toMatchObject({ point: null, precision: "none" });
  const munay = catalogueLodgings.find(entry => entry.id === "384")!;
  expect(municipalLodgingSuggestion(munay)).toMatchObject({ precision: "street", approximate: true });
});
