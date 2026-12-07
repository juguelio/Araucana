"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { Leg } from "@/lib/special-trips/data";

export const BookingRouteFieldsContext = createContext<{
  fields: ReactNode;
  pending: boolean;
  swap: () => void;
  onSpecialRoute: (leg: Leg, date: string) => boolean;
} | null>(null);

export function BookingRoutePanel({ children, privateRoute = false }: { children?: ReactNode; privateRoute?: boolean }) {
  const route = useContext(BookingRouteFieldsContext);
  const [editingBase, setEditingBase] = useState(false);
  if (!route) return <>{children}</>;
  return (
    <section className="booking-route-panel" aria-label="Recorrido y servicio" aria-busy={route.pending}>
      {(!privateRoute || editingBase) && route.fields}
      {(!privateRoute || !editingBase) && children}
      {privateRoute && <button type="button" className="private-place-map-action" aria-expanded={editingBase}
        onClick={() => setEditingBase(!editingBase)}>{editingBase ? "Volver a las paradas" : "Cambiar base del recorrido"}</button>}
    </section>
  );
}
