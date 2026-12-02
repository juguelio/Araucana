import { fechaUTC, leerSemana, lunesDe, sumarDias } from "@/lib/school-runs/week";

export function rangoMes(mes: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) return null;
  const gte = fechaUTC(`${mes}-01`)!;
  const lt = new Date(gte);
  lt.setUTCMonth(lt.getUTCMonth() + 1);
  return { gte, lt };
}

export function calendarMonth(raw: unknown, today: string, focus?: unknown) {
  const range = (typeof raw === "string" && rangoMes(raw)) || rangoMes(today.slice(0, 7))!;
  const first = range.gte.toISOString().slice(0, 10);
  const key = first.slice(0, 7);
  const count = (+range.lt - +range.gte) / 86_400_000;
  const days = Array.from({ length: count }, (_, i) => sumarDias(first, i));
  const selected = [leerSemana(focus), today].find(date => date?.startsWith(key)) ?? first;
  return { key, range, days, selected, previous: sumarDias(first, -1).slice(0, 7), next: range.lt.toISOString().slice(0, 7) };
}

export function weekFocus(start: string, today: string, focus?: string | null) {
  return [leerSemana(focus), today].find(date => date && lunesDe(date) === start) ?? sumarDias(start, 3);
}
