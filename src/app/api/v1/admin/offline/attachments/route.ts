import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAppUserFromToken } from "@/lib/auth/service";
import { isOfficeRole } from "@/lib/auth/roles";
import { receiptTransportBytes } from "@/lib/payments/receipt-image";
import { uploadOfflineAttachment } from "@/lib/admin-offline/attachments";
import { OfflineReview } from "@/lib/admin-offline/review";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: NextRequest) {
  const user = await getAppUserFromToken();
  if (!user?.isActive || !isOfficeRole(user.role)) return NextResponse.json({ error: "Iniciá sesión." }, { status: 401, headers });
  if (request.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: "Origen inválido." }, { status: 403, headers });
  if (Number(request.headers.get("content-length")) > receiptTransportBytes + 8192) {
    return NextResponse.json({ error: "El comprobante supera los 4 MB." }, { status: 413, headers });
  }
  let data: FormData;
  try {
    data = await request.formData();
  } catch {
    return NextResponse.json({ error: "No llegó el comprobante." }, { status: 422, headers });
  }
  const id = z.uuid().safeParse(data.get("id"));
  const file = data.get("receipt");
  if (!id.success || !(file instanceof File) || file.size > receiptTransportBytes) {
    return NextResponse.json({ error: "Se necesita un comprobante válido de hasta 4 MB." }, { status: 422, headers });
  }
  try {
    await uploadOfflineAttachment(user, id.data, file);
    return NextResponse.json({ uploaded: true }, { headers });
  } catch (error) {
    return error instanceof OfflineReview
      ? NextResponse.json({ error: error.message }, { status: 409, headers })
      : NextResponse.json({ error: "El archivo sigue guardado en el equipo. Se volverá a intentar." }, { status: 503, headers });
  }
}
