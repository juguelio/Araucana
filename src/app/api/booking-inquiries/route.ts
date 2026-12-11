import { z } from "zod";
import { limitarPedido } from "@/lib/api/rate-limit";
import { handleApiError, jsonError } from "@/lib/api/responses";
import { prisma } from "@/lib/db/prisma";

const inquiry = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().max(254).pipe(z.email()),
  message: z.string().trim().min(1).max(1500)
});

export async function POST(request: Request) {
  try {
    const blocked = await limitarPedido(request, [{ nombre: "consulta-web", limite: 6, ventanaSegundos: 600 }]);
    if (blocked) return blocked;
    const result = inquiry.safeParse(await request.json().catch(() => null));
    if (!result.success) return jsonError("INVALID_INQUIRY", "Revisá los datos de la consulta.", 422);

    await prisma.bookingNotice.create({ data: result.data });
    return Response.json({ received: true }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
