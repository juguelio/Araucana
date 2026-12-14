"use client";

import type { AirportOfficePickup } from "@/lib/airport/office-pickup";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { saveLodgingPoint } from "./lodging-action";
import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import "./inspection.css";

const InspectionMap = dynamic(() => import("./inspection-map"), {
  ssr: false, loading: () => <p role="status">Cargando red vial y alojamientos…</p>
});

export function CoverageTabs({ children, points, office }: { children: ReactNode; office: AirportOfficePickup; points: Record<string, PickupPoint> }) {
  const [inspect, setInspect] = useState(false);
  const [saved, setSaved] = useState(points);
  return <>
    <div className="coverage-switch" role="group" aria-label="Vista de cobertura">
      <button type="button" aria-pressed={!inspect} onClick={() => setInspect(false)}>Cobertura y ajustes</button>
      <button type="button" aria-pressed={inspect} onClick={() => setInspect(true)}>Calles y alojamientos</button>
    </div>
    <div style={{ display: inspect ? "none" : "contents" }}>{children}</div>
    {inspect && <InspectionMap office={office} points={saved} save={async (id, previous, point) => {
      const result = await saveLodgingPoint(id, previous, point);
      if (!result.error) setSaved(current => ({ ...current, [id]: point }));
      return result;
    }} />}
  </>;
}
