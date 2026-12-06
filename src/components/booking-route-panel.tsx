"use client";

import { createContext, useContext, type ReactNode } from "react";

export const BookingRouteFieldsContext = createContext<{ fields: ReactNode; pending: boolean } | null>(null);

export function BookingRoutePanel({ children }: { children?: ReactNode }) {
  const route = useContext(BookingRouteFieldsContext);
  if (!route) return <>{children}</>;
  return (
    <section className="booking-route-panel" aria-label="Recorrido y servicio" aria-busy={route.pending}>
      {route.fields}
      {children}
    </section>
  );
}
