import { publicBookingEnabled, publicBookingPausedMessage } from "@/lib/booking/public-booking";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { cuposDeReserva, limitarPedido } from "@/lib/api/rate-limit";
import { handleApiError, jsonError } from "@/lib/api/responses";
import { BookingError, createWebReservation } from "@/lib/booking/repository";
import { getAppUserFromToken, getTokenFromRequest } from "@/lib/auth/service";
import { createReservationSchema } from "@/lib/booking/validation";

const bookingErrorResponses: Record<string, { message: string; status: number }> = {
  SEAT_OCCUPIED: { message: "El asiento ya esta ocupado", status: 409 },
  SCHEDULE_NOT_FOUND: { message: "Horario no encontrado", status: 404 },
  SEAT_NOT_FOUND: { message: "Asiento no encontrado", status: 404 },
  STOP_NOT_AVAILABLE: { message: "La parada seleccionada ya no está disponible", status: 409 },
  SCHEDULE_CLOSED: { message: "El horario no esta disponible para reservas", status: 409 },
  CAPACITY_FULL: { message: "No hay suficientes asientos disponibles", status: 409 },
  BOOKING_BUSY: { message: "La salida está recibiendo otras reservas. Intentalo nuevamente.", status: 409 },
  CODE_COLLISION: { message: "No pudimos generar la reserva. Intenta nuevamente", status: 503 }
};

export async function POST(request: Request) {
  if (!publicBookingEnabled) return jsonError("PUBLIC_BOOKING_PAUSED", publicBookingPausedMessage, 403);
  const rafaga = await limitarPedido(request, cuposDeReserva);
  if (rafaga) return rafaga;

  try {
    let payload: unknown;

    try {
      payload = await request.json();
    } catch {
      return jsonError("INVALID_JSON", "Revisa los datos de la reserva", 400);
    }

    const body = createReservationSchema.safeParse(payload);

    if (!body.success) {
      // El primer problema concreto, para que el formulario pueda decir qué corregir.
      const motivo = body.error.issues[0]?.message ?? "Revisa los datos de la reserva";
      return jsonError("VALIDATION_ERROR", motivo, 400);
    }

    const creator = await getAppUserFromToken(getTokenFromRequest(request));
    const reservation = await createWebReservation(body.data, { creator });
    revalidatePath(`/reservar/${reservation.route.slug}`);

    return NextResponse.json({ reservation }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof BookingError) {
      const response = bookingErrorResponses[error.code] ?? { message: error.message, status: 400 };

      return jsonError(error.code, response.message, response.status);
    }

    return handleApiError(error);
  }
}
