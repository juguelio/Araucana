import { papelesDeChofer } from "./papeles";
import { prisma } from "@/lib/db/prisma";

/** Naves de pasajeros activas (sin utilitarios) y choferes activos, igual que el modal del aeropuerto. */
export async function opcionesParaAsignar() {
  const [naves, choferes] = await Promise.all([
    prisma.vehicle.findMany({
      where: { isActive: true, kind: { not: "UTILITARIO" } },
      orderBy: { name: "asc" },
      // Los papeles de la unidad viajan con ella: el selector avisa al asignar (#505) y desde ese aviso
      // se abre la ficha de la nave.
      select: {
        id: true, name: true, internalNumber: true, licensePlate: true,
        rtoDueAt: true, technicalInspectionDueAt: true, policyDueAt: true,
        _count: { select: { seats: true } }
      }
    }),
    prisma.user.findMany({
      where: { role: "DRIVER", isActive: true },
      orderBy: [{ name: "asc" }, { email: "asc" }],
      select: { id: true, name: true, email: true, driverProfile: { select: { licenseCategory: true, licenseExpiresAt: true, criminalRecordExpiresAt: true, phone: true } } }
    })
  ]);

  return {
    naves: naves.map((nave) => ({
      id: nave.id,
      name: nave.name,
      internalNumber: nave.internalNumber,
      licensePlate: nave.licensePlate,
      seats: nave._count.seats,
      rtoDueAt: nave.rtoDueAt,
      technicalInspectionDueAt: nave.technicalInspectionDueAt,
      policyDueAt: nave.policyDueAt
    })),
    // El WhatsApp de la ficha: el Panel le manda al chofer su hoja del día.
    choferes: choferes.map((chofer) => ({ id: chofer.id, label: chofer.name?.trim() || chofer.email, email: chofer.email,
      telefono: chofer.driverProfile?.phone?.trim() || null, ...papelesDeChofer(chofer) }))
  };
}
