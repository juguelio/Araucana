import { privateDestination, type PrivateStop } from "@/lib/airport/private-transfer";
import { isInsideAirportPickupZone } from "@/lib/airport/pickup-zone";
import { canSavePickup, pickupFormFields, type PickupAddressDraft } from "./[code]/pickup-address";
import type { leerAlojamiento } from "./leer-alojamiento";

type Datos = NonNullable<Awaited<ReturnType<typeof leerAlojamiento>>>;
export type EdicionAlojamiento =
  | { kind: "shared"; initial: Extract<Datos, { kind: "shared" }>; name: string; pickup: PickupAddressDraft }
  | { kind: "private"; initial: Extract<Datos, { kind: "private" }>; stops: PrivateStop[] };

export function iniciarAlojamiento(initial: Datos): EdicionAlojamiento {
  if (initial.kind === "private") return { kind: "private", initial, stops: initial.stops };
  return { kind: "shared", initial, name: initial.name, pickup: { address: initial.address, point: initial.point, confirmed: true } };
}

export function cambiosDeAlojamiento(edit: EdicionAlojamiento | null) {
  const fields: Record<string, string> = {};
  if (!edit) return { fields, label: "", changed: false, valid: true, addressChanged: false, outside: false };
  if (edit.kind === "private") {
    const locations = edit.stops.map(({ destination, point }) => ({ destination: destination.trim(), point: point ?? null }));
    const changed = locations.some((place, i) => {
      const old = edit.initial.stops[i];
      return place.destination !== old.destination || place.point?.[0] !== old.point?.[0] || place.point?.[1] !== old.point?.[1];
    });
    if (changed) {
      fields.privateStopPlaces = JSON.stringify(locations);
      fields.previousPickupVersion = edit.initial.version;
    }
    const valid = locations.every(place => place.destination.length > 0);
    return { fields, label: valid ? privateDestination(edit.stops) : "", changed, valid, addressChanged: false, outside: false };
  }
  const { pickup, initial } = edit;
  const addressChanged = pickup.address.trim() !== initial.address.trim()
    || pickup.point?.[0] !== initial.point?.[0] || pickup.point?.[1] !== initial.point?.[1];
  const outside = Boolean(initial.coverage.enabled && pickup.point && !isInsideAirportPickupZone(pickup.point, initial.coverage));
  const changed = addressChanged || edit.name.trim() !== initial.name.trim();
  if (changed) {
    fields.previousPickupVersion = initial.version;
    if (addressChanged) Object.assign(fields, pickupFormFields(pickup));
    if (edit.name.trim() !== initial.name.trim() || addressChanged) fields.pickupName = edit.name.trim();
  }
  return { fields, label: edit.name.trim() || pickup.address.trim(), changed, addressChanged, outside,
    valid: !changed || Boolean(pickup.address.trim() || pickup.point) && canSavePickup(addressChanged, pickup, { airport: true, outside }) };
}
