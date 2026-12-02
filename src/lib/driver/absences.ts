import type { Prisma } from "@prisma/client";
import { localDateKey } from "@/lib/operations/day-board";

export const absenceKinds = [
  { value: "VACATION", label: "Vacaciones" },
  { value: "MEDICAL", label: "Licencia médica" },
  { value: "REQUEST", label: "Solicitud de franco" }
] as const;

export function absenceLabel(kind: string) {
  return absenceKinds.find(({ value }) => value === kind)?.label ?? "Ausencia";
}

export function absenceDate(day: string) {
  return new Date(`${day}T00:00:00Z`);
}

export function absenceDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function absenceRange(first: string, last: string) {
  return { fromDate: { lte: absenceDate(last) }, toDate: { gte: absenceDate(first) } };
}

export async function driverAbsenceProblem(
  tx: Pick<Prisma.TransactionClient, "driverAbsence">,
  { driverId, startsAt, endsAt }: { driverId: string; startsAt: Date; endsAt: Date }
) {
  const first = localDateKey(startsAt);
  const last = localDateKey(new Date(Math.max(+startsAt, +endsAt - 1)));
  const absence = await tx.driverAbsence.findFirst({
    where: { driverId, approved: true, ...absenceRange(first, last) },
    orderBy: [{ fromDate: "asc" }, { id: "asc" }]
  });
  if (absence) return `El chofer no está disponible por ${absenceLabel(absence.kind).toLowerCase()} del ${displayAbsenceDay(absence.fromDate)} al ${displayAbsenceDay(absence.toDate)}.`;
}

export function displayAbsenceDay(date: Date) {
  return absenceDay(date).split("-").reverse().join("/");
}
