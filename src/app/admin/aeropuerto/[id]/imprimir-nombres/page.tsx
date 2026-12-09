import { notFound } from "next/navigation";
import { camposHorarioDeVuelo, horaEfectivaDelVuelo } from "@/lib/airport/effective-time";
import { fechaLocal } from "@/lib/airport/projection";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { pasajerosDeReserva } from "@/lib/booking/repository";
import { prisma } from "@/lib/db/prisma";
import { CartelEditor } from "./cartel-editor";
import "./cartel.css";

export const metadata = { title: "Cartel de bienvenida", robots: { index: false, follow: false } };

const diaDelVuelo = new Intl.DateTimeFormat("es-AR", {
  weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Salta"
});
const nombreLimpio = (nombre: string, apellido: string) => `${nombre} ${apellido}`.replace(/\s+/g, " ").trim();

/**
 * Editor del cartel del arribo en A4. Reúne los traslados compartidos y separa los privados.
 * Con `?porReserva=1` se imprimen los grupos por separado. Cada cartel puede ocupar
 * varias hojas si hace falta para que los nombres se lean de lejos.
 * Se imprime sin la fecha ni la dirección que agrega el navegador.
 */
export default async function ImprimirNombresPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ porReserva?: string }>;
}) {
  await getCurrentReservationsUserOrRedirect();
  const { id } = await params;
  const porReserva = (await searchParams)?.porReserva === "1";
  const flight = await prisma.flight.findUnique({
    where: { id, direction: "ARRIVAL" },
    select: {
      number: true,
      ...camposHorarioDeVuelo,
      reservations: {
        where: { reservation: { status: { not: "CANCELLED" } } },
        orderBy: { reservation: { createdAt: "asc" } },
        select: {
          isPrivate: true,
          reservation: {
            select: {
              id: true,
              passengerCount: true,
              passengers: true,
              passenger: { select: { firstName: true, lastName: true, documentType: true, documentId: true } }
            }
          }
        }
      }
    }
  });
  if (!flight) notFound();

  const grupos = flight.reservations.map(({ reservation, isPrivate }) => {
    const pasajeros = pasajerosDeReserva(reservation).map(({ firstName, lastName }, index) => ({
      id: `${reservation.id}-${index}`, nombre: nombreLimpio(firstName, lastName)
    })).filter(pasajero => pasajero.nombre);
    return {
      nombres: pasajeros.map(p => p.nombre), ids: pasajeros.map(p => p.id),
      total: Math.max(reservation.passengerCount, pasajeros.length), privado: isPrivate
    };
  });
  const pie = `Vuelo ${flight.number} · ${diaDelVuelo.format(horaEfectivaDelVuelo(flight))}`;
  return <CartelEditor key={id} flightId={id} number={flight.number} grupos={grupos} pie={pie} porReserva={porReserva}
    backHref={`/admin/aeropuerto?date=${fechaLocal(flight.scheduledAt)}#vuelo-${id}`} />;
}
