import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { CompartirOrdenChofer } from "@/components/compartir-orden-chofer";
import { CopiarLink } from "@/components/copiar-link";
import { ImprimirTodas } from "@/components/imprimir-todas";
import { SpecialTripOrderSheet } from "@/components/special-trip-order-sheet";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { getLegalCompanies } from "@/lib/special-trips/legal-companies";
import { siteOrigin } from "@/lib/site-origin";
import { getSpecialTripOrder } from "@/lib/special-trips/service-order";
import { specialTripOrderPath } from "@/lib/special-trips/service-order-link";

export const metadata = { title: "Orden de servicio de viaje especial" };

export default async function SpecialTripOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentReservationsUserOrRedirect();
  const { id } = await params;
  const trip = await getSpecialTripOrder(id);
  if (!trip) notFound();
  const legal = await getLegalCompanies();
  const path = trip.status === "CANCELLED" ? null : specialTripOrderPath(trip);
  const url = path ? `${await siteOrigin()}${path}` : null;
  const drivers = new Map(trip.assignments.flatMap(({ driver, coDriver }) => [driver, coDriver].flatMap((quien) => quien ? [[quien.id, quien] as const] : [])));
  const needsCopy = !trip.assignments.length || trip.assignments.some(({ driver, coDriver }) => !driver?.driverProfile?.phone || (coDriver && !coDriver.driverProfile?.phone));
  return (
    <AdminShell title="Orden de servicio" eyebrow="Viajes especiales" role={user.role}
      action={<div className="form-actions no-print">
        <Link className="ghost-button" href={`/admin/viajes-especiales/${id}`}>Volver al viaje</Link>
        <ImprimirTodas cantidad={1} />
      </div>}>
      {url && drivers.size > 0 && (
        <div className="form-actions no-print">
          {Array.from(drivers.values(), driver => (
            <CompartirOrdenChofer key={driver.id} url={url} driverId={driver.id} name={driver.name || driver.email} phone={driver.driverProfile?.phone} />
          ))}
        </div>
      )}
      {url && needsCopy && <CopiarLink url={url} ayuda="El chofer puede abrir la hoja sin usuario hasta el día siguiente a la finalización del viaje." />}
      <SpecialTripOrderSheet trip={trip} legal={legal} />
    </AdminShell>
  );
}
