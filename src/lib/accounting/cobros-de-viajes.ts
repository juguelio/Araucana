import { collectionCurrency } from "@/lib/payments/currency";
import { prisma } from "@/lib/db/prisma";
import { dateOnly, parseMoney, paymentKinds } from "@/lib/special-trips/data";
import type { AccountingIncomeItem, AccountingPeriod } from "./types";

type Cobro = {
  tripId: string; client: string; currency: string; destination: string; status: string;
  serviceDate?: Date; endDate?: Date | null;
  indice: number; pago: { id?: string; date?: string; amount?: string; kind?: string; method?: string; note?: string; currency?: string };
  vehicleId: string | null; vehicleName: string | null; driverId: string | null; driverName: string | null;
};

export function ingresoDeCobro(row: Cobro): AccountingIncomeItem | null {
  const { pago } = row;
  const fecha = typeof pago.date === "string" && dateOnly(pago.date);
  const importe = typeof pago.amount === "string" && parseMoney(pago.amount);
  if (!fecha || !importe) return null;
  const tipo = pago.kind === "DEPOSIT" ? paymentKinds.DEPOSIT : paymentKinds.PAYMENT;
  const destino = row.destination.split("\n").filter(Boolean).join(" · ") || "Sin destino";
  return {
    id: `viaje:${row.tripId}:${row.indice}`, tripId: row.tripId, source: "special-trip", code: row.client,
    description: [row.client, tipo, pago.method, pago.note, destino].filter(Boolean).join(" · "),
    amountCents: importe, currency: collectionCurrency.safeParse(pago.currency).data ?? row.currency, occurredAt: fecha, departureAt: row.serviceDate, endDate: row.endDate,
    vehicleId: row.vehicleId ?? "sin-nave", vehicleName: row.vehicleName ?? "Sin nave individualizada",
    driverId: row.driverId, driverName: row.driverName, routeFrom: "Viaje especial", routeTo: destino,
    routeLabel: `Viaje especial · ${destino}`, status: row.status, paymentStatus: tipo,
    method: typeof pago.method === "string" && pago.method ? pago.method : null
  };
}

/** Un ingreso por cobro fechado. El día es el escrito en la seña/pago, incluso si el viaje sale otro mes. */
export async function cobrosDeViajes(period: AccountingPeriod, vehicleId?: string) {
  const filas = await prisma.$queryRaw<Cobro[]>`
    SELECT t.id AS "tripId", t.client, t.currency, t.status, t."serviceDate", t."endDate", t."destinationSearch" AS destination,
      p.valor AS pago, p.ordinal::int AS indice, equipo."vehicleId", v.name AS "vehicleName",
      equipo."driverId", COALESCE(u.name, u.email) AS "driverName"
    FROM "SpecialTrip" t
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(t.payments) = 'array'
      THEN t.payments ELSE '[]'::jsonb END) WITH ORDINALITY AS p(valor, ordinal)
    LEFT JOIN LATERAL (
      SELECT CASE WHEN COUNT(DISTINCT a."vehicleId") = 1 THEN MIN(a."vehicleId") END AS "vehicleId",
        CASE WHEN COUNT(DISTINCT a."driverId") = 1 AND COUNT(*) = COUNT(a."driverId")
          AND COUNT(a."coDriverId") = 0 THEN MIN(a."driverId") END AS "driverId"
      FROM "SpecialTripAssignment" a WHERE a."tripId" = t.id
    ) equipo ON TRUE
    LEFT JOIN "Vehicle" v ON v.id = equipo."vehicleId"
    LEFT JOIN "User" u ON u.id = equipo."driverId"
    WHERE p.valor->>'date' >= ${period.from.toISOString().slice(0, 10)}
      AND p.valor->>'date' < ${period.to.toISOString().slice(0, 10)}
      AND (${vehicleId ?? null}::text IS NULL OR equipo."vehicleId" = ${vehicleId ?? null})`;
  return filas.flatMap((fila) => ingresoDeCobro(fila) ?? []);
}
