import { NextResponse, type NextRequest } from "next/server";
import { isOfficeRole } from "@/lib/auth/roles";
import { getAppUserFromToken } from "@/lib/auth/service";
import { BookingError } from "@/lib/booking/repository";
import { offlineOperation } from "@/lib/admin-offline/contracts";
import { applyOfflineOperation, canSendOfflineOperation } from "@/lib/admin-offline/operations";
import { OfflineReview } from "@/lib/admin-offline/review";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: NextRequest) {
  const user = await getAppUserFromToken();
  if (!user?.isActive || !isOfficeRole(user.role)) {
    return NextResponse.json({ error: "Volvé a iniciar sesión con tu cuenta de oficina." }, { status: 401, headers });
  }
  if (request.headers.get("sec-fetch-site") === "cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) {
    return NextResponse.json({ error: "Formato de envío inválido." }, { status: 415, headers });
  }
  const text = await request.text();
  const parsed = offlineOperation.safeParse(readOperation(text));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Operación inválida." }, { status: 422, headers });
  }
  if (parsed.data.actorId !== user.id || !canSendOfflineOperation(user, parsed.data.command)) {
    return NextResponse.json({ error: "Esta cuenta no puede enviar la operación." }, { status: 403, headers });
  }

  try {
    const result = await applyOfflineOperation(user, parsed.data);
    return NextResponse.json(result, { headers });
  } catch (error) {
    if (error instanceof OfflineReview || (error instanceof BookingError && error.code !== "BOOKING_BUSY")) {
      return NextResponse.json({ error: error.message }, { status: 409, headers });
    }
    return NextResponse.json({ error: "El servidor todavía no pudo guardar el cambio. Se volverá a intentar." }, { status: 503, headers });
  }
}

function readOperation(text: string): unknown {
  if (text.length > 65_536) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
