import { z } from "zod";
import { listAirportFlights } from "@/lib/airport/booking";
import { asegurarVuelosRealesDelDia } from "@/lib/airport/freshness";
import { handleApiError, jsonError } from "@/lib/api/responses";
import { requireReservationsUser } from "@/lib/auth/service";
import { prisma } from "@/lib/db/prisma";

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    await requireReservationsUser(request);
    const date = z.iso.date().safeParse(new URL(request.url).searchParams.get("date"));
    if (!date.success) return jsonError("VALIDATION_ERROR", "Elegí un día válido.", 400);
    const { code } = await params;
    const reservation = await prisma.reservation.findUnique({
      where: { code },
      select: { id: true, status: true, passengerCount: true, airportDetails: { select: { flightId: true, isPrivate: true } } }
    });
    if (!reservation?.airportDetails) return jsonError("RESERVATION_NOT_FOUND", "No encontramos el traslado al aeropuerto.", 404);
    if (reservation.status === "CANCELLED") return jsonError("RESERVATION_LOCKED", "La reserva está cancelada.", 409);

    await asegurarVuelosRealesDelDia(date.data);
    const day = await listAirportFlights({ date: date.data, excludeReservationId: reservation.id });
    const { isPrivate, flightId } = reservation.airportDetails;
    const flights = day.filter(flight => {
      if (flight.id === flightId) return true;
      const hasRoom = isPrivate || flight.available === null || flight.available >= reservation.passengerCount;
      return hasRoom && (flight.privateBookable || flight.started);
    }).map(flight => ({
      id: flight.id, direction: flight.direction, number: flight.number, airline: flight.airline, origin: flight.origin,
      source: flight.source, scheduledAt: flight.scheduledAt, estimatedAt: flight.estimatedAt,
      available: isPrivate ? null : flight.available, requiresStartedOverride: !flight.privateBookable && flight.started
    }));
    return Response.json({ flights }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}
