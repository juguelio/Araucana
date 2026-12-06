import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { formatTravelDay, travelDayKey } from "@/lib/booking/admin-filters";
import { estadoDelVoucher } from "@/lib/booking/voucher";
import { horaConocida, ordenarPorViaje } from "@/lib/booking/admin-travel-order";
import { hrefFicha } from "../corporativos/formato";

export default async function ReservasDeAgencia({ searchParams }: {
  searchParams: Promise<{ cliente?: string | string[] }>;
}) {
  const session = await getCurrentReservationsUserOrRedirect();
  const { cliente } = await searchParams;
  if (typeof cliente !== "string" || !cliente.trim()) notFound();
  const agency = await prisma.referralAgency.findUnique({
    where: { nameKey: cliente.trim().toLowerCase() },
    select: { name: true, reservations: { select: {
      id: true, code: true, shortCode: true, status: true, createdAt: true, passengerCount: true,
      passenger: { select: { firstName: true, lastName: true } },
      schedule: { select: { departureAt: true } },
      airportDetails: { select: { serviceDate: true, flight: { select: { scheduledAt: true } } } },
      chapelcoDetails: { select: { serviceDate: true } }
    } } }
  });
  if (!agency) notFound();
  const referrals = agency.reservations;
  return <AdminShell role={session.role} eyebrow="Agencias" title={`Reservas de ${agency.name}`}
    action={<Link className="ghost-button" href={hrefFicha(agency.name)}>Volver a la ficha</Link>}>
    <section className="plain-card admin-section" aria-label="Reservas de la agencia">
      {referrals.length ? <div className="table-scroll"><table className="data-table" aria-label="Reservas derivadas">
        <thead><tr><th>Reserva</th><th>Fecha del viaje</th><th>Titular</th><th>Pasajeros</th><th>Estado</th></tr></thead>
        <tbody>{ordenarPorViaje(referrals, "desc").map(r => {
          const day = travelDayKey(r.chapelcoDetails?.serviceDate, horaConocida(r) ?? r.airportDetails?.serviceDate);
          return <tr key={r.id}>
            <th scope="row"><Link className="table-link" href={`/admin/reservas/${encodeURIComponent(r.code)}`} prefetch={false}>{r.shortCode}</Link></th>
            <td>{formatTravelDay(day)}</td><td>{r.passenger.firstName} {r.passenger.lastName}</td>
            <td>{r.passengerCount}</td><td>{estadoDelVoucher(r.status)}</td>
          </tr>;
        })}</tbody>
      </table></div> : <p className="muted">Todavía no hay reservas cargadas con esta agencia en «Derivado por».</p>}
    </section>
  </AdminShell>;
}
