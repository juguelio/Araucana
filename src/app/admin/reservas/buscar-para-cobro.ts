"use server";

import { Prisma } from "@prisma/client";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { formatShortCode, normalizeShortCode } from "@/lib/booking/codes";
import { normalizarBusqueda } from "@/lib/booking/normalizar-busqueda";
import { prisma } from "@/lib/db/prisma";

export type ReservaParaCobro = {
  code: string; shortCode: string; passenger: string; currency: string; totalCents: number;
  flightNumber: string | null; hasReceipt: boolean;
};

export async function buscarParaCobro(busqueda: string, currency: string, excluidas: string[]) {
  await getCurrentReservationsUserOrRedirect();
  const texto = normalizarBusqueda(busqueda.slice(0, 100));
  if (texto.length < 2) return [];
  const corto = normalizeShortCode(texto);
  const nombre = Prisma.sql`translate(lower(p."firstName" || ' ' || p."lastName"), 'áéíóúüñ', 'aeiouun')`;
  const palabras = texto.split(/\s+/).map(palabra => Prisma.sql`strpos(${nombre}, ${palabra}) > 0`);
  // Mismas condiciones de cobro que findAirportPaymentReservations. Se vuelven a validar al confirmar.
  const rows = await prisma.$queryRaw<ReservaParaCobro[]>`
    SELECT r.code, r."shortCode", r.currency, r."totalCents", p."firstName" || ' ' || p."lastName" AS passenger,
           a."flightNumber", (pay."receiptBlobPathname" IS NOT NULL) AS "hasReceipt"
    FROM "Reservation" r JOIN "Passenger" p ON p.id = r."passengerId"
    LEFT JOIN "AirportReservationDetails" a ON a."reservationId" = r.id
    LEFT JOIN "Payment" pay ON pay."reservationId" = r.id
    WHERE r."bookingMode" = 'AIRPORT' AND r.currency = ${currency} AND r."totalCents" > 0
      AND r.status IN ('PENDING_PAYMENT', 'CONFIRMED')
      AND (pay.id IS NULL OR (pay.provider = 'MANUAL' AND pay.status IN ('PENDING', 'REJECTED')))
      ${excluidas.length ? Prisma.sql`AND r.code NOT IN (${Prisma.join(excluidas)})` : Prisma.empty}
      AND ((${Prisma.join(palabras, " AND ")}) OR r.code = ${texto.toUpperCase()}
           OR (${corto} <> '' AND strpos(r."shortCode", ${corto}) > 0))
    ORDER BY (r."shortCode" = ${corto}) DESC, r."createdAt" DESC, r.id
    LIMIT 12`;
  return rows.map(row => ({ ...row, shortCode: formatShortCode(row.shortCode) }));
}
