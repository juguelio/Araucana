import { parseDate } from "@internationalized/date";

export type TemporalKind = "date" | "time" | "datetime-local" | "month";

function dateValue(raw: string): string | null {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(raw);
  const iso = parts ? `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}` : raw;
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  try {
    return parseDate(iso).toString() === iso ? iso : null;
  } catch {
    return null;
  }
}

function timeValue(raw: string): string | null {
  const parts = /^(\d{1,2}):(\d{1,2})$/.exec(raw) ?? /^(\d{1,2})(\d{2})$/.exec(raw);
  if (!parts || Number(parts[1]) > 23 || Number(parts[2]) > 59) return null;
  return `${parts[1].padStart(2, "0")}:${parts[2].padStart(2, "0")}`;
}

/** Local wall-clock values. Only the service that consumes them knows its time zone. */
export function parseTemporal(kind: TemporalKind, text: string): string | null {
  const raw = text.trim();
  if (!raw) return "";
  if (kind === "date") return dateValue(raw);
  if (kind === "time") return timeValue(raw);
  if (kind === "month") {
    const parts = /^(\d{1,2})\/(\d{4})$/.exec(raw) ?? /^(\d{2})(\d{4})$/.exec(raw);
    const month = parts ? `${parts[2]}-${parts[1].padStart(2, "0")}` : raw;
    return dateValue(month + "-01") ? month : null;
  }
  const parts = /^(\S+)\s*(?:T|·|\s)\s*(\S+)$/.exec(raw);
  if (!parts) return null;
  const day = dateValue(parts[1]);
  const time = timeValue(parts[2]);
  return day && time ? `${day}T${time}` : null;
}

export function displayTemporal(kind: TemporalKind, value: string): string {
  if (!value || kind === "time") return value;
  const [day, time] = value.split("T");
  const date = day.split("-").reverse().join("/");
  return time ? `${date} ${time}` : date;
}

export type TemporalLimits = { min?: string; max?: string; availableValues?: readonly string[] };

export function isOffered(value: string, { min, max, availableValues }: TemporalLimits): boolean {
  return (!min || value >= min) && (!max || value <= max) && (!availableValues || availableValues.includes(value));
}
