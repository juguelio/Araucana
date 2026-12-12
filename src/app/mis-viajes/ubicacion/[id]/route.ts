import { prisma } from "@/lib/db/prisma";
import { currentTraveler } from "@/lib/traveler/session";
import { passengerIds } from "@/lib/traveler/trips";
import { airportTarget, recentPosition, specialTripsForTracking } from "@/lib/traveler/tracking";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  const user = await currentTraveler();
  if (!user) return Response.json(null, { status: 401, headers });
  const { id } = await params;
  const now = new Date();
  if (new URL(request.url).searchParams.get("tipo") === "especial") {
    const [trip] = await specialTripsForTracking(user, now, id);
    return Response.json(await recentPosition(trip?.target ?? null, now), { headers });
  }
  const trip = await prisma.reservation.findFirst({
    where: { id, bookingMode: "AIRPORT", status: "CONFIRMED", passengerId: { in: await passengerIds(user.email) },
      ...(!user.hostedEmail && { travelerClaims: { some: { googleSub: user.googleSub } } }) },
    select: { airportDetails: { select: { flight: { select: {
      id: true, scheduledAt: true, status: true, source: true, number: true
    } } } } }
  });
  const flight = trip?.airportDetails?.flight;
  const target = flight ? await airportTarget(id, flight, now) : null;
  return Response.json(await recentPosition(target, now), { headers });
}
