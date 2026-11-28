import { Prisma, type PrismaClient } from "@prisma/client";
import { rangoDePagina, type OrdenDeListado } from "@/lib/admin/list-order";

export const passengerColumns = ["pasajero", "email", "telefono", "reservas", "alta"] as const;
export type PassengerColumn = (typeof passengerColumns)[number];
type ProfileRow = { id: string; firstName: string; lastName: string; email: string; phone: string; documentType: string; documentId: string; reservations: number; excursions: number; latestCode: string | null };

export async function listCrmPassengers(db: PrismaClient, query: string, page: number, order: OrdenDeListado<PassengerColumn>) {
  // Buscar en las fichas originales permite encontrar al titular por un contacto anterior.
  const terms = query.trim().split(/\s+/).filter(Boolean).map(term => {
    const pattern = "%" + term.replace(/[\\%_]/g, "\\$&") + "%";
    return Prisma.sql`(m."firstName" ILIKE ${pattern} OR m."lastName" ILIKE ${pattern} OR m.email ILIKE ${pattern} OR m.phone ILIKE ${pattern} OR m."documentId" ILIKE ${pattern})`;
  });
  const where = terms.length ? Prisma.sql`AND p.id IN (
    SELECT COALESCE(m."crmProfileId", m.id) FROM "Passenger" m WHERE ${Prisma.join(terms, " AND ")}
  )` : Prisma.empty;
  const [count] = await db.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total FROM "Passenger" p WHERE p."crmProfileId" IS NULL ${where}`;
  const range = rangoDePagina(count.total, page, 25);
  const dir = order.direccion === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const columns = {
    pasajero: Prisma.sql`p."firstName" ${dir}, p."lastName" ${dir}`,
    email: Prisma.sql`p.email ${dir}`, telefono: Prisma.sql`p.phone ${dir}`,
    reservas: Prisma.sql`reservations ${dir}, p."createdAt" DESC`, alta: Prisma.sql`p."createdAt" ${dir}`
  };
  const passengers = await db.$queryRaw<ProfileRow[]>`
    WITH transfers AS (
      SELECT COALESCE(m."crmProfileId", m.id) AS profile, COUNT(*)::int AS qty,
        (array_agg(r.code ORDER BY r."createdAt" DESC, r.id DESC))[1] AS latest
      FROM "Passenger" m JOIN "Reservation" r ON r."passengerId" = m.id GROUP BY 1
    ), excursions AS (
      SELECT COALESCE(m."crmProfileId", m.id) AS profile, COUNT(*)::int AS qty
      FROM "Passenger" m JOIN "ExcursionBooking" e ON e."passengerId" = m.id GROUP BY 1
    )
    SELECT p.id, p."firstName", p."lastName", p.email, p.phone, p."documentType", p."documentId",
      COALESCE(t.qty, 0) AS reservations, COALESCE(e.qty, 0) AS excursions, t.latest AS "latestCode"
    FROM "Passenger" p LEFT JOIN transfers t ON t.profile = p.id LEFT JOIN excursions e ON e.profile = p.id
    WHERE p."crmProfileId" IS NULL ${where}
    ORDER BY ${columns[order.columna]}, p.id ${dir} LIMIT 25 OFFSET ${range.skip}`;
  return { passengers, range };
}
