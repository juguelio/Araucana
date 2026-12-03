import type { BoardRow } from "@/lib/operations/day-board";

export function boardFilter(value?: string | null) {
  if (value === "nave" || value === "chofer" || value === "sobrecupo") return value;
  return value === "todo" || value === "1" ? "todo" : null;
}

export function matchesBoardFilter(row: BoardRow, filter: ReturnType<typeof boardFilter>) {
  if (!filter) return true;
  if (row.programmed) return false;
  if (filter === "nave") return row.missingVehicle;
  if (filter === "chofer") return row.missingDriver;
  if (filter === "sobrecupo") return row.overbooked;
  return row.missingVehicle || row.missingDriver || row.overbooked;
}
