"use client";

import { useState, useActionState } from "react";
import type { PrivateStop } from "@/lib/airport/private-transfer";
import { PrivatePlacesEditor } from "./private-places-editor";
import "./private-transfer.css";
import { updatePrivateTransfer } from "./private-edit-action";

export function PrivateTransferEdit({ code, direction, initialStops }: {
  direction: "ARRIVAL" | "DEPARTURE";
  code: string; initialStops: PrivateStop[];
}) {
  const [stops, setStops] = useState(initialStops);
  const [result, save, pending] = useActionState(async () => updatePrivateTransfer(code, stops, null), { ok: "" });
  return <form action={save}>
    <fieldset disabled={pending} className="private-transfer-fields">
      <PrivatePlacesEditor stops={stops} direction={direction} disabled={pending} onChange={setStops} />
      <button className="button" type="submit">{pending ? "Guardando…" : "Guardar pasajeros y paradas"}</button>
    </fieldset>
    {result.error && <p role="alert">{result.error}</p>}
    {result.ok && <p role="status">{result.ok}</p>}
  </form>;
}
