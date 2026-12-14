"use client";

import type { ReactNode } from "react";
import { PrivateItineraryContext } from "@/app/reservar/[slug]/private-airport-context";
import { useItineraryRows } from "../../viajes-especiales/trip-itinerary";
import type { Leg } from "@/lib/special-trips/data";

export function PrivateRoute({ legs, maxDate, onChange, children }: {
  legs: Leg[]; maxDate?: string; onChange: (legs: Leg[]) => void; children?: ReactNode;
}) {
  const { rows, add } = useItineraryRows({ airport: true, legs, maxDate, serviceDate: legs[0].departureDate ?? "",
    commit: next => onChange(next.slice(1)) });
  const controls = { rows, add: () => add("transfer"), full: legs.length >= 200 };
  if (children) return <PrivateItineraryContext.Provider value={controls}>{children}</PrivateItineraryContext.Provider>;
  return <section className="trip-search" aria-label="Tramos del traslado privado">
    {rows}
    <div className="private-trip-tools">
      <button className="trip-search-add-return" type="button" disabled={controls.full} onClick={controls.add}>
        <span aria-hidden="true">+</span> Agregar parada
      </button>
    </div>
  </section>;
}
