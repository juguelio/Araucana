import { prisma } from "@/lib/db/prisma";
import { argentina } from "@/lib/special-trips/data";

export const shortDateTime = new Intl.DateTimeFormat("es-AR", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: argentina
});

/** «2027-02-01T10:00» (hora local del tramo) → «1 feb, 10:00». Si no es ese formato, se muestra tal cual. */
export function horaTramo(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return value;
  const [, y, m, d, hh, mm] = match;
  const fecha = new Date(`${y}-${m}-${d}T00:00:00Z`);
  if (!Number.isFinite(+fecha)) return value;
  const dia = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: "UTC" }).format(fecha);
  return `${dia}, ${hh}:${mm}`;
}

/** La ficha y el calendario muestran todas las asignaciones, incluso las de otro día o chofer. */
export function getTripRecord(id: string) {
  return prisma.specialTrip.findUnique({
    where: { id },
    include: {
      agencyLink: { include: { integration: { select: { agencyName: true } }, changes: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] } } },
      assignments: {
        orderBy: { startsAt: "asc" },
        include: {
          vehicle: { select: { name: true, internalNumber: true } },
          driver: { select: { name: true, email: true } }, coDriver: { select: { name: true, email: true } }
        }
      },
      sources: { orderBy: [{ sheet: "asc" }, { row: "asc" }] }
    }
  });
}
