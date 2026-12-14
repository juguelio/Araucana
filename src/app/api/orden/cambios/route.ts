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
  const encoder = new TextEncoder();
  let cancelado = false;
  let cerrar = () => {};
  const stream = new ReadableStream({
    async start(controller) {
      let terminado = false;
      let salir: (() => void) | undefined;
      const enviar = (texto: string) => {
        if (!terminado) controller.enqueue(encoder.encode(texto + "\n"));
      };
      const latido = setInterval(() => enviar(""), 20_000);
      const fin = setTimeout(() => cerrar(), duracion);
      cerrar = () => {
        if (terminado) return;
        terminado = true;
        clearInterval(latido);
        clearTimeout(fin);
        request.signal.removeEventListener("abort", cerrar);
        salir?.();
        if (!cancelado) controller.close();
      };
      request.signal.addEventListener("abort", cerrar);
      if (request.signal.aborted) return cerrar();
      try {
        salir = await escucharOrden(id => {
          if (id === null || !reservas || reservas.has(id)) enviar("cambio");
        });
        if (terminado) return salir();
        enviar("listo");
      } catch {
        cerrar();
      }
    },
    cancel() { cancelado = true; cerrar(); }
  });
  return new Response(stream, { headers: {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    "X-Accel-Buffering": "no",
    "X-Content-Type-Options": "nosniff"
  } });
}
