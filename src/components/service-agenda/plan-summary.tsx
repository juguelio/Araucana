import type { DayPlan } from "@/lib/admin/calendar-event";
import styles from "./month.module.css";

// Las direcciones del mapa incluyen departamento, provincia y país. La ficha conserva el texto completo.
export function placeName(place: string) {
  return place.split(",", 1)[0].trim() || place;
}

export function PlanIcon({ name }: { name: "place" | "van" }) {
  return <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {name === "place" ? <path d="M19.5 10c0 5-7.5 12-7.5 12S4.5 15 4.5 10a7.5 7.5 0 1 1 15 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z" />
      : <path d="M4 17H2V6a1 1 0 0 1 1-1h13a2 2 0 0 1 1.7 1l4.3 6v5h-2M8 17h8M2 11h19M14 5v6M8 5v6M8 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z" />}
  </svg>;
}

export function PlanSummary({ plan, hideUnassigned }: { plan: DayPlan; hideUnassigned?: boolean }) {
  const place = plan.places.at(-1);
  return <>
    <span className={styles.planLine}>
      <PlanIcon name="place" />
      {place ? placeName(place) : "Ubicación pendiente"}
    </span>
    {(plan.vehicles.length > 0 || !hideUnassigned) && <span className={styles.planLine} data-missing={!plan.vehicles.length || undefined}>
      <PlanIcon name="van" />
      {plan.vehicles.join(", ") || "Sin nave asignada"}
    </span>}
  </>;
}
