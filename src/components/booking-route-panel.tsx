"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { PlaceSearchOption } from "./place-search-input";
import type { Leg } from "@/lib/special-trips/data";
import type { PrivateStop } from "@/lib/airport/private-transfer";

export type AirportEndpointProps = {
  side: "from" | "to";
  stop?: PrivateStop;
  open: boolean;
  onOpenChange: (side: "from" | "to" | null) => void;
  children: ReactNode;
};

export const BookingRouteFieldsContext = createContext<{
  fields: ReactNode;
  airportField: (props: AirportEndpointProps) => ReactNode;
  pending: boolean;
  swap: () => void;
  restoreSharedAirportRoute: () => void;
  specialPlaceOptions: (field: "origin" | "destination", query: string, opposite: string, date: string, allowRegular: boolean) => PlaceSearchOption[];
  onSpecialRoute: (leg: Leg, date: string) => boolean;
} | null>(null);

export function BookingRoutePanel({ children, privateRoute = false }: { children?: ReactNode; privateRoute?: boolean }) {
  const route = useContext(BookingRouteFieldsContext);
  const [editingBase, setEditingBase] = useState(false);
  if (!route) return <>{children}</>;
  return (
    <section className="booking-route-panel trip-search-bar" aria-label="Recorrido y servicio" aria-busy={route.pending}>
      {(!privateRoute || editingBase) && route.fields}
      {(!privateRoute || !editingBase) && children}
      {privateRoute && <button type="button" className="private-place-map-action" aria-expanded={editingBase}
        onClick={() => setEditingBase(!editingBase)}>{editingBase ? "Volver a las paradas" : "Cambiar base del recorrido"}</button>}
    </section>
  );
}
