"use client";

import { useState, useActionState } from "react";
import type { PrivateStop } from "@/lib/airport/private-transfer";
import { linkLegs } from "@/lib/special-trips/itinerary";
import { emptyLeg, type Leg } from "@/lib/special-trips/data";
import { privateLegs, privateRoute, type PrivateItinerary } from "@/lib/airport/private-itinerary";
import { PrivateRoute } from "./private-route";
import { PrivatePlacesEditor } from "./private-places-editor";
import "./private-transfer.css";
import { updatePrivateTransfer } from "./private-edit-action";

export function PrivateTransferEdit({ code, direction, initialStops, initialItinerary, start, end }: {
  initialItinerary?: PrivateItinerary; start?: string; end?: string;
  direction: "ARRIVAL" | "DEPARTURE";
  code: string; initialStops: PrivateStop[];
}) {
  const [stops, setStops] = useState(initialStops);
  const [before, setBefore] = useState<Leg[]>(() => privateLegs(initialItinerary ?? []).filter(leg => leg.beforeFlight));
  const [legs, setLegs] = useState<Leg[]>(() => privateLegs(initialItinerary ?? []).filter(leg => !leg.beforeFlight));
  const route = start ? privateRoute(direction, stops, legs, start.slice(0, 10)) : undefined;
  const [result, save, pending] = useActionState(async () => updatePrivateTransfer(code, stops, null, route && [
    ...before.map(leg => ({ ...leg, beforeFlight: true })), ...route.slice(1)
  ]), { ok: "" });
  return <form action={save}>
    <fieldset disabled={pending} className="private-transfer-fields">
      {route && before.length > 0 && <>
        <h3>Antes del vuelo</h3>
        <PrivateRoute legs={[emptyLeg, ...linkLegs(before)]} maxDate={start?.slice(0, 10)} onChange={setBefore} />
      </>}
      <PrivatePlacesEditor stops={stops} direction={direction} disabled={pending} onChange={setStops} />
      {route && <PrivateRoute legs={route} maxDate={end?.slice(0, 10)} onChange={setLegs} />}
      {route && end && legs.length > 0 && <small>Si cambia la base, revisá también la dirección de la reserva de vuelta.</small>}
      <button className="button" type="submit">{pending ? "Guardando…" : "Guardar pasajeros y paradas"}</button>
    </fieldset>
    {result.error && <p role="alert">{result.error}</p>}
    {result.ok && <p role="status">{result.ok}</p>}
  </form>;
}
