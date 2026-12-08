import { referenceSchema } from "@/lib/agency-trips/contract";
import { agencyResponse, validate } from "@/lib/agency-trips/http";
import { getAgencyTrip } from "@/lib/agency-trips/repository";

export async function GET(request: Request, { params }: { params: Promise<{ referencia: string }> }) {
  return agencyResponse(request, async access => {
    const reference = validate(referenceSchema, (await params).referencia);
    return { data: { viaje: await getAgencyTrip(access, reference) } };
  });
}
