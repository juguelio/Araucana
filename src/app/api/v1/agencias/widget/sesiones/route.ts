import { issueWidgetLink } from "@/lib/agency-trips/access";
import { referenceSchema } from "@/lib/agency-trips/contract";
import { privateResponse, validate } from "@/lib/agency-trips/http";

export async function POST(request: Request) {
  return privateResponse(async () => {
    const reference = new URL(request.url).searchParams.get("referencia");
    if (reference !== null) validate(referenceSchema, reference);
    const { integrationId, ticket, expiresAt } = await issueWidgetLink(request);
    const url = new URL(`/agencias/widget/${integrationId}`, request.url);
    if (reference) url.searchParams.set("referencia", reference);
    // El fragmento llega al navegador sin formar parte de la petición HTTP del iframe.
    url.hash = new URLSearchParams({ inicio: ticket }).toString();
    return { data: { url: url.href, vence: expiresAt.toISOString() }, status: 201 };
  });
}
