import { notFound } from "next/navigation";
import { PrintButton } from "@/app/reservas/[code]/voucher/print-button";
import { fechaLocal } from "@/lib/airport/projection";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { pasajerosDeReserva } from "@/lib/booking/repository";
import { prisma } from "@/lib/db/prisma";
import "./cartel.css";

export const metadata = { title: "Cartel de bienvenida", robots: { index: false, follow: false } };

const NOMBRES_POR_HOJA = 5;

export default async function ImprimirNombresPage({ params }: {
  params: Promise<{ id: string }>;
}) {
  await getCurrentReservationsUserOrRedirect();
  const { id } = await params;
  const flight = await prisma.flight.findUnique({
    where: { id, direction: "ARRIVAL" },
    select: {
      number: true,
      scheduledAt: true,
      reservations: {
        where: { reservation: { status: { not: "CANCELLED" } } },
        orderBy: { reservation: { createdAt: "asc" } },
        select: {
          reservation: {
            select: {
              passengers: true,
              passenger: { select: { firstName: true, lastName: true, documentType: true, documentId: true } }
            }
          }
        }
      }
    }
  });
  if (!flight) notFound();

  const nombres = flight.reservations
    .flatMap(({ reservation }) => pasajerosDeReserva(reservation))
    .map(({ firstName, lastName }) => `${firstName.trim()} ${lastName.trim()}`.trim())
    .filter(Boolean);
  const hojas = Array.from({ length: Math.ceil(nombres.length / NOMBRES_POR_HOJA) }, (_, index) =>
    nombres.slice(index * NOMBRES_POR_HOJA, (index + 1) * NOMBRES_POR_HOJA)
  );

  return (
    <main className="cartel-aeropuerto">
      <div className="cartel-aeropuerto-controles">
        <a className="ghost-button" href={`/admin/aeropuerto?date=${fechaLocal(flight.scheduledAt)}#vuelo-${id}`}>
          Volver a vuelos
        </a>
        <h1>Cartel de bienvenida · {flight.number}</h1>
        {nombres.length > 0 && <PrintButton />}
      </div>
      {nombres.length === 0 && <p>Este arribo todavía no tiene pasajeros para imprimir.</p>}
      {hojas.map((hoja, index) => (
        <section className="cartel-aeropuerto-hoja" key={index}>
          <img src="/logo-cartel-aeropuerto.jpg" width={1097} height={481} alt="La Araucana" />
          <h2>BIENVENIDOS</h2>
          <ul>
            {hoja.map((nombre, posicion) => <li key={posicion}>{nombre}</li>)}
          </ul>
        </section>
      ))}
    </main>
  );
}
