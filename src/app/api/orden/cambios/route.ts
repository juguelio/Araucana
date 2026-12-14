import { canalDeAvisos } from "@/lib/api/canal";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { z } from "zod";
import { escucharOrden, firmaValida } from "@/lib/airport/order-events";

export const maxDuration = 300;

const esquema = z.object({ listado: z.literal(true) }).or(z.object({
  ids: z.array(z.string().max(128)).min(1).max(5000),
  vence: z.number().int(),
  firma: z.string().max(64)
}));

export async function POST(request: Request) {
  const datos = esquema.safeParse(await request.json().catch(() => null));
  if (!datos.success) return new Response(null, { status: 400 });
  let reservas: Set<string> | undefined;
  let duracion = 280_000;
  if ("listado" in datos.data) {
    // Sólo el personal del listado puede recibir avisos de cualquier reserva.
    await getCurrentReservationsUserOrRedirect();
  } else {
    const { ids, vence, firma } = datos.data;
    if (!firmaValida(ids, vence, firma)) return new Response(null, { status: 403 });
    reservas = new Set(ids);
    duracion = Math.min(duracion, vence - Date.now());
  }
  return canalDeAvisos(request, duracion, enviar => escucharOrden(id => {
    if (id === null || !reservas || reservas.has(id)) enviar("cambio");
  }));
}
