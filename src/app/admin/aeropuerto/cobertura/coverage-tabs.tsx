"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import "./inspection.css";

const InspectionMap = dynamic(() => import("./inspection-map"), {
  ssr: false, loading: () => <p role="status">Cargando red vial y alojamientos…</p>
});

export function CoverageTabs({ children }: { children: ReactNode }) {
  const [inspect, setInspect] = useState(false);
  return <>
    <div className="coverage-switch" role="group" aria-label="Vista de cobertura">
      <button type="button" aria-pressed={!inspect} onClick={() => setInspect(false)}>Cobertura y ajustes</button>
      <button type="button" aria-pressed={inspect} onClick={() => setInspect(true)}>Calles y alojamientos</button>
    </div>
    <div style={{ display: inspect ? "none" : "contents" }}>{children}</div>
    {inspect && <InspectionMap />}
  </>;
}
