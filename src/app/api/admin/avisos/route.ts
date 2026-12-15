import { randomUUID } from "node:crypto";
import { z } from "zod";
import { canalDeAvisos } from "@/lib/api/canal";
import { handleApiError } from "@/lib/api/responses";
import { requireReservationsUser } from "@/lib/auth/service";
import { isSuperAdminRole } from "@/lib/auth/roles";
import { editVersion, editVersionSelect } from "@/lib/booking/edit-version";
import { escucharOrden, escucharPanel } from "@/lib/db/avisos";
import { prisma } from "@/lib/db/prisma";

export const maxDuration = 300;
const duracion = 280_000;
const esquema = z.union([
  z.object({ bandeja: z.literal(true) }),
  z.object({ code: z.string().min(1).max(128), version: z.string().length(64) })
]);

export async function POST(request: Request) {
  try {
    const user = await requireReservationsUser(request);
    const parsed = esquema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return new Response(null, { status: 400 });
    if ("bandeja" in parsed.data) {
      return canalDeAvisos(request, duracion, enviar => escucharPanel(tema => {
        if (tema === null || tema === "avisos" || tema === "leido:" + user.id || tema === "ticket:" + user.id ||
          (tema === "mejoras" && isSuperAdminRole(user.role))) enviar("cambio");
      }));
    }

    const { code, version } = parsed.data;
    const reserva = await prisma.reservation.findUnique({ where: { code }, select: { id: true } });
    if (!reserva) return new Response(null, { status: 404 });
    const reservationId = reserva.id;
    const id = randomUUID();
    return canalDeAvisos(request, duracion, async enviar => {
      let secuencia = 0;
      async function actualizar() {
        const turno = ++secuencia;
        const [actual, editores] = await Promise.all([
          prisma.reservation.findUnique({ where: { id: reservationId }, select: editVersionSelect }),
          prisma.reservationEditor.findMany({
            where: { reservationId, id: { not: id }, expiresAt: { gt: new Date() } },
            select: { userId: true }, distinct: ["userId"]
          })
        ]);
        const usuarios = editores.length ? await prisma.user.findMany({
          where: { id: { in: editores.map(e => e.userId) } }, select: { id: true, name: true }
        }) : [];
        if (turno === secuencia) enviar(JSON.stringify({
          cambio: !actual || editVersion(actual) !== version,
          nombres: usuarios.map(u => u.id === user.id ? "Otra pestaña de tu cuenta" : u.name || "Otra persona")
        }));
      }
      const revisar = () => { void actualizar().catch(() => enviar("error")); };
      const panel = await escucharPanel(tema => {
        if (tema === null || tema === "edicion:" + reservationId) revisar();
      });
      let orden: (() => void) | undefined;
      const salir = () => {
        panel();
        orden?.();
        void prisma.reservationEditor.deleteMany({ where: { id } }).catch(() => {});
      };
      try {
        orden = await escucharOrden(tema => {
          if (tema === null || tema === reservationId) revisar();
        });
        await prisma.reservationEditor.deleteMany({ where: { expiresAt: { lte: new Date() } } });
        await prisma.reservationEditor.create({ data: {
          id, reservationId, userId: user.id, expiresAt: new Date(Date.now() + duracion)
        } });
        await actualizar();
        return salir;
      } catch (error) {
        salir();
        throw error;
      }
    });
  } catch (error) {
    return handleApiError(error);
  }
}
