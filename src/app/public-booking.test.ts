import { describe, expect, it, vi } from "vitest";
import { POST as reserveSeats } from "./api/v1/reservations/route";
import { POST as reserveAirport } from "./api/v1/airport/reservations/route";
import { POST as reserveAirportRoundTrip } from "./api/v1/airport/reservations/round-trip/route";
import { createReservationAction } from "./reservar/[slug]/actions";
import { createChapelcoReservationAction } from "./reservar/[slug]/chapelco-actions";

vi.mock("@/lib/booking/public-booking", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/booking/public-booking")>(), publicBookingEnabled: false
}));

describe("pausa de reservas públicas", () => {
  it.each([reserveSeats, reserveAirport, reserveAirportRoundTrip])("rechaza el alta por API", async (post) => {
    const response = await post(new Request("https://araucana.test", { method: "POST" }));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "PUBLIC_BOOKING_PAUSED" } });
  });

  it("rechaza los formularios de ruta y Chapelco que quedaron abiertos", async () => {
    const expected = { ok: false, message: "Las reservas en línea están pausadas por el momento." };
    expect(await createReservationAction({} as Parameters<typeof createReservationAction>[0])).toEqual(expected);
    expect(await createChapelcoReservationAction({} as Parameters<typeof createChapelcoReservationAction>[0])).toEqual(expected);
  });
});
