"use client";

import { useState } from "react";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { PlacePicker } from "./place-picker";

type LocationDraft = { name: string; point: PickupPoint | null };

export function BookingLocationFields({ disabled, error }: {
  disabled: boolean; error?: string;
}) {
  const [origin, setOrigin] = useState<LocationDraft>({ name: "", point: null });
  const [destination, setDestination] = useState<LocationDraft>({ name: "", point: null });

  return <fieldset disabled={disabled} className="admin-form-grid">
    <legend>Puntos de subida y bajada (opcionales)</legend>
    <PlacePicker label="Desde" locationLabel="del origen" mapActionLabel="Ubicar el origen en el mapa"
      value={origin.name} point={origin.point} onChange={(name, point) => setOrigin({ name, point })} />
    <PlacePicker label="Hacia" locationLabel="del destino" mapActionLabel="Ubicar el destino en el mapa"
      value={destination.name} point={destination.point} onChange={(name, point) => setDestination({ name, point })} />
    <input type="hidden" name="locations" value={JSON.stringify({
      ...(origin.name.trim() && { origin }), ...(destination.name.trim() && { destination })
    })} />
    {error && <p className="field-error span-2" role="alert">{error}</p>}
  </fieldset>;
}
