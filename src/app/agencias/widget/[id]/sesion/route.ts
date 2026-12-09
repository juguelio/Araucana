import { activateWidget } from "@/lib/agency-trips/access";
import { privateResponse } from "@/lib/agency-trips/http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return privateResponse(async () => {
    const { grant, expiresAt } = await activateWidget(request, (await params).id);
    return { data: { grant, vence: expiresAt.toISOString() } };
  });
}
