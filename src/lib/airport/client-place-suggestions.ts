import { searchGoogleAirportPlaces, type GoogleSuggestion } from "./google-place-search";
import { isIntersectionQuery, prioritizeLocalPlaces, splitPlaceQuery, splitStreetAddress } from "./place-search-area";
import type { PickupPoint } from "./pickup-zone";
import type { AirportPlaceSuggestion } from "./place-suggestions";

export async function fetchPlaceSuggestions(address: string, scope: "shared" | "private" | "worldwide", signal: AbortSignal): Promise<AirportPlaceSuggestion[]> {
  const response = await fetch("/api/v1/airport/address", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "suggestions", address, scope }),
    signal
  });
  if (!response.ok) throw new Error("No se pudieron consultar las sugerencias.");
  return (await response.json()).matches;
}

export type AirportSearchOption = AirportPlaceSuggestion | GoogleSuggestion;
const addressTypes = new Set(["street_address", "premise", "subpremise"]);
const areaTypes = new Set(["locality", "sublocality", "neighborhood", "route", "administrative_area_level_3"]);

export async function searchSharedPlaces(address: string, useGoogle: boolean,
  token: { current: google.maps.places.AutocompleteSessionToken | null }, signal: AbortSignal): Promise<AirportSearchOption[]> {
  if (useGoogle && !isIntersectionQuery(address)) {
    const { name, context } = splitPlaceQuery(address);
    try {
      let matches = await searchGoogleAirportPlaces(address, token, signal);
      if (signal.aborted) return [];
      if (!context) matches = prioritizeLocalPlaces(matches, place => place.label);
      if (splitStreetAddress(name)) matches = matches.filter(place => place.types.some(type => addressTypes.has(type)));
      if (matches.length) return matches;
    } catch {
      token.current = null;
    }
  }
  return fetchPlaceSuggestions(address, "shared", signal);
}

export async function resolveGoogleSuggestion(suggestion: GoogleSuggestion) {
  const place = suggestion.toPlace();
  await place.fetchFields({ fields: ["location"] });
  if (!place.location) throw new Error("No se pudo ubicar el lugar.");
  const approximate = suggestion.types.some(type => areaTypes.has(type));
  const point: PickupPoint = [place.location.lat(), place.location.lng()];
  return { source: suggestion.source, label: suggestion.label, point, approximate,
    precision: approximate ? "interpolated" as const : "exact" as const };
}
