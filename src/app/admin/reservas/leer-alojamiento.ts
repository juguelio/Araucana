"use server";

import { privateStopsSchema } from "@/lib/airport/private-transfer";
import { getAirportCoverage } from "@/lib/airport/pickup-zone-settings";
import type { PickupPoint } from "@/lib/airport/pickup-zone";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";

export async function leerAlojamiento(code: string) {
  await getCurrentReservationsUserOrRedirect();
  const details = await prisma.airportReservationDetails.findFirst({
    where: { reservation: { code, status: { not: "CANCELLED" } } },
    select: { isPrivate: true, privateStops: true, pickupName: true, pickupAddress: true,
      pickupLatitude: true, pickupLongitude: true, updatedAt: true }
  });
  if (!details) return null;
  const version = details.updatedAt.toISOString();
  if (details.isPrivate) {
    const stops = privateStopsSchema.safeParse(details.privateStops);
    if (!stops.success) return null;
    return { kind: "private", version, stops: stops.data } as const;
  }
  const point: PickupPoint | null = details.pickupLatitude !== null && details.pickupLongitude !== null
    ? [details.pickupLatitude, details.pickupLongitude] : null;
  return { kind: "shared", version, name: details.pickupName ?? "", address: details.pickupAddress ?? "",
    point, coverage: await getAirportCoverage() } as const;
}
