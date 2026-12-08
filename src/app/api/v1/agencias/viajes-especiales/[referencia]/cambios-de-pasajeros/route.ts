import { changePassengersSchema, referenceSchema } from "@/lib/agency-trips/contract";
import { agencyResponse, body, validate } from "@/lib/agency-trips/http";
import { changeAgencyPassengers } from "@/lib/agency-trips/repository";

export async function POST(request: Request, { params }: { params: Promise<{ referencia: string }> }) {
  return agencyResponse(request, async access => {
    const reference = validate(referenceSchema, (await params).referencia);
    return { data: await changeAgencyPassengers(access, reference, await body(request, changePassengersSchema)) };
  });
}
