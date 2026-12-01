"use client";

import { configuredStopPoints, routeStopPoint } from "@/lib/booking/route-stops";
import { RoutePlacePicker } from "./route-place-picker";
import { corridorStops, destinationsFrom, fareStopName } from "@/lib/booking/segment-fares";

export function SegmentStopFields({ route, boarding, dropoff, onChange, disabled, dropoffErrorId }: {
  route: Parameters<typeof destinationsFrom>[0] & { currency: string };
  boarding: string;
  dropoff: string;
  onChange: (boarding: string, dropoff: string) => void;
  disabled?: boolean;
  dropoffErrorId?: string;
}) {
  const stops = corridorStops(route);
  const selectedEnd = stops.length ? fareStopName(dropoff) : dropoff;
  const destinations = destinationsFrom(route, boarding);
  if (stops.length === 0 && destinations.length < 2) return null;
  const points = configuredStopPoints([route]);
  const price = new Intl.NumberFormat("es-AR", { style: "currency", currency: route.currency, maximumFractionDigits: 2 });
  function changeBoarding(next: string) {
    const valid = destinationsFrom(route, next).some((fare) => fare.name === (selectedEnd || route.to));
    onChange(next, valid ? dropoff : "");
  }
  return (
    <>
      {stops.length > 0 && (
        <>
          <label>
            Parada de subida
            <select name="boardingStop" disabled={disabled} value={boarding} onChange={(event) => changeBoarding(event.target.value)}>
              {stops.slice(0, -1).map((name) => <option key={name} value={name === route.from ? "" : name}>{name}</option>)}
            </select>
          </label>
          {!disabled && <RoutePlacePicker pointFor={name => routeStopPoint(name, points)} field="desde" names={stops.slice(0, -1)} current={boarding || route.from}
            onChoose={name => changeBoarding(name === route.from ? "" : name)} />}
        </>)}
      <label>
        Parada de bajada
        <select name="dropoffStop" disabled={disabled} value={selectedEnd} aria-invalid={Boolean(dropoffErrorId)} aria-describedby={dropoffErrorId} onChange={(event) => onChange(boarding, event.target.value)}>
          {destinations.map(({ name, priceCents }) => (
            <option key={name} value={name === route.to ? "" : name}>{name} · {price.format(priceCents / 100)}</option>
          ))}
        </select>
      </label>
      {!disabled && <RoutePlacePicker pointFor={name => routeStopPoint(name, points)} field="hacia" names={destinations.map(fare => fare.name)} current={selectedEnd || route.to}
        onChoose={name => onChange(boarding, name === route.to ? "" : name)} />}
    </>
  );
}
