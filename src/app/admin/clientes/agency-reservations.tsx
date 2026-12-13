import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { camposHorarioDeVuelo } from "@/lib/airport/effective-time";
import { formatTravelDay, travelDayKey } from "@/lib/booking/admin-filters";
import { estadoDelVoucher } from "@/lib/booking/voucher";
import { horaConocida, ordenarPorViaje } from "@/lib/booking/admin-travel-order";

export async function AgencyReservations({ agencyName }: { agencyName: string }) {
  const agency = await prisma.referralAgency.findUnique({
    where: { nameKey: agencyName.trim().toLowerCase() },
    select: { name: true, reservations: { select: {
      id: true, code: true, shortCode: true, status: true, createdAt: true, passengerCount: true,
      passenger: { select: { firstName: true, lastName: true } },
      schedule: { select: { departureAt: true } },
      airportDetails: { select: { serviceDate: true, flight: { select: camposHorarioDeVuelo } } },
      chapelcoDetails: { select: { serviceDate: true } }
    } } }
  });
  if (!agency) notFound();
  const referrals = agency.reservations;
  return <section className="plain-card admin-section" aria-label="Reservas de la agencia">
      <header className="agencia-cabecera"><h2>Reservas derivadas ({referrals.length})</h2>
        <Link className="button" href={`/admin/reservas/nueva?agencia=${encodeURIComponent(agency.name)}`}>Cargar reserva</Link>
      </header>
      {referrals.length ? <div className="table-scroll listado-panel"><table className="data-table" aria-label="Reservas derivadas">
        <thead><tr><th>Reserva</th><th>Fecha del viaje</th><th>Titular</th><th>Pasajeros</th><th>Estado</th></tr></thead>
        <tbody>{ordenarPorViaje(referrals, "desc").map(r => {
          const day = travelDayKey(r.chapelcoDetails?.serviceDate, horaConocida(r) ?? r.airportDetails?.serviceDate);
          return <tr key={r.id}>
            <th scope="row" data-label="Reserva"><Link className="table-link" href={`/admin/reservas/${encodeURIComponent(r.code)}`} prefetch={false}>{r.shortCode}</Link></th>
            <td data-label="Fecha del viaje">{formatTravelDay(day)}</td><td data-label="Titular">{r.passenger.firstName} {r.passenger.lastName}</td>
            <td data-label="Pasajeros">{r.passengerCount}</td><td data-label="Estado">{estadoDelVoucher(r.status)}</td>
          </tr>;
        })}</tbody>
      </table></div> : <p className="muted">Todavía no hay reservas cargadas con esta agencia en «Derivado por».</p>}
    </section>;
}
