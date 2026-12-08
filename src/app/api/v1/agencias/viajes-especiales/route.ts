import { createAgencyTripSchema } from "@/lib/agency-trips/contract";
import { agencyResponse, body } from "@/lib/agency-trips/http";
import { createAgencyTrip } from "@/lib/agency-trips/repository";

export async function POST(request: Request) {
  return agencyResponse(request, async access => {
    const { viaje, created } = await createAgencyTrip(access, await body(request, createAgencyTripSchema));
    return { data: { viaje }, status: created ? 201 : 200 };
  });
}
