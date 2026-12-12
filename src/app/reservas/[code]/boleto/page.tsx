import Link from "next/link";
import { notFound } from "next/navigation";
import { AuthorizationError } from "@/lib/auth/service";
import { requireReservationAccess } from "@/lib/booking/access";
import { currentTraveler } from "@/lib/traveler/session";
import { passengerIds } from "@/lib/traveler/trips";
import { prisma } from "@/lib/db/prisma";
import { getReservationByCode } from "@/lib/booking/repository";
import { BoletoCard } from "../boleto-card";
import { CompartirComprobante } from "../compartir-comprobante";
import { PrintButton } from "./print-button";

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export const dynamic = "force-dynamic";

type BoletoPageProps = {
  params: Promise<{ code: string }>;
};

/**
 * Versión imprimible del boleto del servicio público.
 * Se abre con el enlace privado de la reserva; el personal del panel también entra con su sesión.
 */
export default async function BoletoPage({ params }: BoletoPageProps) {
  const { code } = await params;
  const normalized = code.toUpperCase();

  let returnTo = `/reservas/${normalized}`;
  try {
    await requireReservationAccess(normalized);
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    // Las reservas anteriores al enlace privado también aparecen en la cuenta de su titular.
    const traveler = await currentTraveler();
    const ownTicket = traveler && await prisma.reservation.findFirst({
      where: { code: normalized, bookingMode: "SEATED", passengerId: { in: await passengerIds(traveler.email) },
        ...(!traveler.hostedEmail && { travelerClaims: { some: { googleSub: traveler.googleSub } } }) },
      select: { id: true }
    });
    returnTo = "/mis-viajes";
    if (!ownTicket) return (
      <main className="page-shell section">
        <h1>Boleto privado</h1>
        <p>El boleto se abre con el enlace privado que envía La Araucana. Si lo necesitás, escribinos con tu código de reserva.</p>
        <a href="/soporte">Contactar al equipo</a>
      </main>
    );
  }

  const reservation = await getReservationByCode(normalized);
  if (!reservation) notFound();

  const boletos = reservation.serviceTickets ?? (reservation.serviceTicket ? [reservation.serviceTicket] : []);
  if (!boletos.length) {
    return (
      <main className="page-shell section">
        <h1>Esta reserva no lleva boleto numerado</h1>
        <p>El boleto con número de serie es para el servicio público. Para traslados, excursiones y charters usá el voucher de la reserva.</p>
        <Link href={returnTo}>Volver a mi reserva</Link>
      </main>
    );
  }

  const anulado = boletos.every((boleto) => boleto.status === "ANULADO");

  return (
    <main className="page-shell section boleto-hoja">
      <div className="boleto-acciones no-print">
        <div>
          <p className="eyebrow">{boletos.length > 1 ? `${boletos.length} boletos` : `Boleto ${boletos[0].displayNumber}`}</p>
          <p>
            {anulado ? "Estos boletos están anulados: no son válidos para viajar." : "Podés mostrarlos desde el celular o imprimirlos."}
          </p>
        </div>
        <div className="form-actions">
          <Link className="ghost-button" href={returnTo}>
            {returnTo === "/mis-viajes" ? "Volver a Mis viajes" : "Volver a la reserva"}
          </Link>
          {returnTo !== "/mis-viajes" && <CompartirComprobante reservation={reservation} kind="boleto" />}
          <PrintButton />
        </div>
      </div>

      {boletos.map((boleto) => (
        <BoletoCard
          key={boleto.displayNumber}
          reservation={reservation}
          ticket={boleto}
          passenger={reservation.passengers?.[boleto.passengerIndex] ?? null}
        />
      ))}
    </main>
  );
}
