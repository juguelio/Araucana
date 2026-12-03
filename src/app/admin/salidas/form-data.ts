import { listAdminRoutes } from "@/lib/booking/repository";
import { prisma } from "@/lib/db/prisma";
import { papelesDeChofer } from "@/lib/fleet/papeles";

export async function getScheduleFormData() {
  const [routes, vehicles, drivers] = await Promise.all([
    listAdminRoutes(),
    prisma.vehicle.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: {
            seats: true
          }
        }
      }
    }),
    prisma.user.findMany({ where: { isActive: true, role: "DRIVER" }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, driverProfile: { select: { licenseCategory: true, licenseExpiresAt: true, criminalRecordExpiresAt: true } } } })
  ]);

  return { routes, vehicles, drivers: drivers.map(d => ({ id: d.id, label: d.name || d.email, email: d.email, ...papelesDeChofer(d) })) };
}
