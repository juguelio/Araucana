import { z } from "zod";

const mappedPlace = z.object({
  name: z.string().trim().min(1).max(500),
  point: z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)])
});

export const bookingLocationsSchema = z.object({
  origin: mappedPlace.optional(),
  destination: mappedPlace.optional()
});

export type BookingLocations = z.infer<typeof bookingLocationsSchema>;

export function readBookingLocations(value: unknown): BookingLocations {
  const result = bookingLocationsSchema.safeParse(value);
  return result.success ? result.data : {};
}

export function locationMapUrl(location: [latitude: number, longitude: number] | string) {
  if (typeof location === "string") {
    return `https://www.openstreetmap.org/search?${new URLSearchParams({ query: location })}`;
  }
  const [latitude, longitude] = location;
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=17/${latitude}/${longitude}`;
}
