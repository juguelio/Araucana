import { randomUUID } from "node:crypto";
import { z } from "zod";
import { canalDeAvisos } from "@/lib/api/canal";
import { handleApiError } from "@/lib/api/responses";
import { requireAuthenticatedUser } from "@/lib/auth/service";
import { isOfficeRole, isAccountingRole } from "@/lib/auth/roles";
import { escucharPanel } from "@/lib/db/avisos";
import { prisma } from "@/lib/db/prisma";

export const maxDuration = 300;
const duracion = 280_000;
const esquema = z.object({
  fecha: z.iso.date(),
  tipo: z.enum(["Ingreso", "Egreso"]).optional()
});

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser(request);
    const datos = esquema.safeParse(await request.json().catch(() => null));
    if (!datos.success) return new Response(null, { status: 400 });
    const { fecha, tipo } = datos.data;
    if (!isOfficeRole(user.role) && (tipo || !isAccountingRole(user.role))) {
      return new Response(null, { status: 403 });
    }
    if (!tipo) return canalDeAvisos(request, duracion, enviar => escucharPanel(tema => {
      if (tema === null || tema === "caja" || tema === "movimiento") enviar("cambio");
    }));

    return canalDeAvisos(request, duracion, async enviar => {
      const id = randomUUID();
      let revision = 0;
      async function actualizar() {
        const turno = ++revision;
        const cargas = await prisma.cashEditor.findMany({
          where: { day: fecha, id: { not: id }, expiresAt: { gt: new Date() } },
          select: { userId: true, kind: true }, distinct: ["userId", "kind"]
        });
        const personas = cargas.length ? await prisma.user.findMany({
          where: { id: { in: cargas.map(c => c.userId) } }, select: { id: true, name: true }
        }) : [];
        if (turno !== revision) return;
        enviar(JSON.stringify(cargas.map(c => {
          const nombre = c.userId === user.id ? "Otra pestaña de tu cuenta" :
            personas.find(p => p.id === c.userId)?.name || "Otra persona";
          return nombre + " está cargando un " + c.kind.toLowerCase();
        })));
      }
      const cancelar = await escucharPanel(tema => {
        if (tema === "movimiento") enviar("movimiento");
        if (tema === null || tema === "cargas") void actualizar().catch(() => enviar("error"));
      });
      const salir = () => {
        cancelar();
        void prisma.cashEditor.deleteMany({ where: { id } }).catch(() => {});
      };
      try {
        await prisma.cashEditor.deleteMany({ where: { expiresAt: { lte: new Date() } } });
        await prisma.cashEditor.create({ data: {
          id, day: fecha, kind: tipo, userId: user.id, expiresAt: new Date(Date.now() + duracion)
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
