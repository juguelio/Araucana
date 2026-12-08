import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { PrintButton } from "@/app/reservas/[code]/voucher/print-button";
import { camposHorarioDeVuelo, horaEfectivaDelVuelo } from "@/lib/airport/effective-time";
import { fechaLocal } from "@/lib/airport/projection";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { pasajerosDeReserva } from "@/lib/booking/repository";
import { prisma } from "@/lib/db/prisma";
import { hojasDelCartel } from "./cartel";
import "./cartel.css";

export const metadata = { title: "Cartel de bienvenida", robots: { index: false, follow: false } };

const diaDelVuelo = new Intl.DateTimeFormat("es-AR", {
  weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Salta"
});
const nombreLimpio = (nombre: string, apellido: string) => `${nombre} ${apellido}`.replace(/\s+/g, " ").trim();

/**
 * Cartel de bienvenida de un arribo (3-dic): **una hoja A4 apaisada por vuelo**, con los nombres de
 * todos los pasajeros lo más grandes que entren (`cartel.ts`). Es lo que se usa en el aeropuerto: un
 * cartel por vuelo, no uno por persona. Con `?porReserva=1` se vuelve al modo viejo, una hoja por
 * reserva (útil si viajan varios grupos y se quieren carteles separados).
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
          reservation: {
            select: {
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

  const grupos = flight.reservations.map(({ reservation }) => {
    const nombres = pasajerosDeReserva(reservation).map(({ firstName, lastName }) => nombreLimpio(firstName, lastName)).filter(Boolean);
    return { nombres, total: Math.max(reservation.passengerCount, nombres.length) };
  });
  const hojas = hojasDelCartel(grupos, porReserva);
  const pie = `Vuelo ${flight.number} · ${diaDelVuelo.format(horaEfectivaDelVuelo(flight))}`;
  const reservas = grupos.filter((grupo) => grupo.nombres.length).length;

  return (
    <main className="cartel-aeropuerto">
      <div className="cartel-aeropuerto-controles">
        <a className="ghost-button" href={`/admin/aeropuerto?date=${fechaLocal(flight.scheduledAt)}#vuelo-${id}`}>
          Volver a vuelos
        </a>
        <h1>Cartel de bienvenida · {flight.number}</h1>
        {hojas.length > 0 && <>
          <nav className="cartel-aeropuerto-modo" aria-label="Cómo armar los carteles">
            <a href="?" aria-current={!porReserva ? "page" : undefined}>Un cartel por vuelo</a>
            <a href="?porReserva=1" aria-current={porReserva ? "page" : undefined}>Uno por reserva</a>
          </nav>
          <PrintButton />
        </>}
      </div>
      {hojas.length > 0
        ? <p className="cartel-aeropuerto-resumen">{hojas.length} {hojas.length === 1 ? "hoja" : "hojas"} A4 apaisadas
          {porReserva && reservas > 1 ? ` · una por reserva (${reservas})` : " · con todos los pasajeros del vuelo"}. Así se van a imprimir.</p>
        : <p>Este arribo todavía no tiene pasajeros para imprimir.</p>}
      {hojas.map((hoja, index) => (
        <div className="cartel-aeropuerto-marco" key={index}>
          <section className="cartel-aeropuerto-hoja" aria-label={`Cartel ${index + 1} de ${hojas.length}`}
            style={{ "--pt": hoja.puntos } as CSSProperties}>
            <header>
              <img src="/logo.svg" width={1200} height={600} alt="La Araucana Viajes" />
              <p>Bienvenidos</p>
            </header>
            <ul data-columnas={hoja.columnas}>
              {hoja.nombres.map((renglones, posicion) => <li key={posicion}>
                {renglones.map((renglon, numero) => <span key={numero}>{renglon}</span>)}</li>)}
            </ul>
            {hoja.sinNombre > 0 && <p className="cartel-aeropuerto-acompanantes">
              y {hoja.sinNombre} {hoja.sinNombre === 1 ? "acompañante" : "acompañantes"}</p>}
            <footer>{pie}{porReserva ? ` · ${hoja.pasajeros} ${hoja.pasajeros === 1 ? "pasajero" : "pasajeros"}` : ""}</footer>
          </section>
        </div>
      ))}
    </main>
  );
}
