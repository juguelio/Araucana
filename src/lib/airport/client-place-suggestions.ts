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
