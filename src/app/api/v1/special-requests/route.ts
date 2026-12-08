import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { cuposDePedidoEspecial, limitarPedido } from "@/lib/api/rate-limit";
import { handleApiError, jsonError } from "@/lib/api/responses";
import { recordEntityAudit } from "@/lib/audit/entity";
import { guestActor } from "@/lib/audit/record";
import { prisma } from "@/lib/db/prisma";
import { pedidoEspecialSchema, PedidoEspecialError, pedidosEspecialesHabilitados, viajeDelPedido } from "@/lib/special-trips/pedido-web";

const noStore = { "Cache-Control": "private, no-store" };

/**
 * Pedido de viaje especial desde la web. Entra como viaje especial «Pendiente» con el importe por
 * confirmar: no reserva naves, no cobra. Ver `lib/special-trips/pedido-web.ts`.
 */
export async function POST(request: Request) {
  if (!pedidosEspecialesHabilitados()) {
    return jsonError("SPECIAL_REQUESTS_PAUSED", "Los pedidos de viaje especial desde la web todavía no están habilitados. Escribinos por WhatsApp.", 403);
  }
  const rafaga = await limitarPedido(request, cuposDePedidoEspecial);
  if (rafaga) return rafaga;

  const payload = await request.json().catch(() => null);
  const parsed = pedidoEspecialSchema.safeParse(payload);
  if (!parsed.success) return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Revisá los datos del pedido.", 400);
  const pedido = parsed.data;
  // El robot que completa todo recibe la misma respuesta que una persona, y no se guarda nada.
  if (pedido.website?.trim()) return NextResponse.json({ code: "PED-000000" }, { status: 201, headers: noStore });

  try {
    const { codigo, data } = viajeDelPedido(pedido);
    await prisma.$transaction(async (tx) => {
      // Mismo pedido enviado dos veces (doble clic, reintento): queda uno solo.
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${pedido.creationId}, 0))`;
      if (await tx.specialTrip.findUnique({ where: { id: pedido.creationId }, select: { id: true } })) return;
      const trip = await tx.specialTrip.create({ data });
      await recordEntityAudit(tx, {
        actor: guestActor, entity: "SPECIAL_TRIP", entityId: trip.id, entityLabel: trip.client.slice(0, 120),
        summary: `Pedido de viaje especial desde la web (${codigo}).`, after: trip, json: ["legs", "payments"]
      });
    });
    revalidatePath("/admin/viajes-especiales");
    return NextResponse.json({ code: codigo }, { status: 201, headers: noStore });
  } catch (error) {
    if (error instanceof PedidoEspecialError) return jsonError("VALIDATION_ERROR", error.message, 400);
    return handleApiError(error);
  }
}
