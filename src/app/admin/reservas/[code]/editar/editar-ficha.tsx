import { initialAirportCoverage, type PickupPoint } from "@/lib/airport/pickup-zone";
import { getAirportCoverage } from "@/lib/airport/pickup-zone-settings";
import { getAirportExtras } from "@/lib/airport/extras-settings";
import { reservationPriceBasis } from "@/lib/booking/reservation-edit";
import { DISABILITY_DOCUMENT_PROVIDER } from "@/lib/booking/disability-fare";
import type { ReservationDetailDto } from "@/lib/booking/types";
import { updateReservationAction } from "../../actions";
import type { ContenidoFicha } from "../ficha-layout";
import type { pagoDeFicha } from "../ficha-pago";
import { ReservationEditForm } from "../reservation-edit-form";
import { serviceMoveFor } from "./service-options";

export async function EditarFicha({ reserva: reservation, ficha, pago, cobros }: {
  reserva: ReservationDetailDto; ficha: ContenidoFicha; pago: ReturnType<typeof pagoDeFicha>; cobros?: string;
}) {
  const airport = reservation.airportDetails;
  const pickup = reservation.status === "CANCELLED" ? null : airport ?? reservation.chapelcoDetails;
  const point: PickupPoint | null = pickup?.pickupLatitude != null && pickup.pickupLongitude != null
    ? [pickup.pickupLatitude, pickup.pickupLongitude] : null;
  const [coverage, extras, service] = await Promise.all([
    airport && pickup ? getAirportCoverage() : initialAirportCoverage,
    airport ? getAirportExtras() : null,
    serviceMoveFor(reservation)
  ]);

  const reservaPago = pago.corregir ? reservation.payment : null;
  return (
    <ReservationEditForm version={reservation.editVersion} cobros={cobros} ficha={ficha} action={updateReservationAction} code={reservation.code} passenger={reservation.passenger}
      referredBy={reservation.referredBy ?? ""}
      service={service ?? undefined}
      groupContact={Boolean(airport?.referenceName && !reservation.passenger.lastName)}
      airport={reservation.bookingMode === "AIRPORT"}
      counts={airport?.isPrivate || reservation.status === "CANCELLED" ? undefined : {
        price: reservationPriceBasis(reservation),
        totalCents: reservation.totalCents,
        currency: reservation.currency,
        airport: Boolean(airport),
        // La tarifa sin cargo por discapacidad es de un solo pasajero adulto: ahí no se cargan menores.
        disability: pago.documentacion,
        route: reservation.route,
        boardingStop: reservation.boardingStop ?? "",
        dropoffStop: reservation.dropoffStop ?? "",
        extras: extras ?? { zoneExtraCents: 0, sportsLuggageCents: 0 },
        paymentApproved: reservation.payment?.status === "APPROVED" && reservation.payment.provider !== DISABILITY_DOCUMENT_PROVIDER,
        paymentReceiptPending: reservation.payment?.status === "PENDING" && Boolean(reservation.payment.receiptBlobPathname)
          && reservation.payment.provider !== DISABILITY_DOCUMENT_PROVIDER
      }}
      transfer={pickup && !airport?.isPrivate ? {
        address: pickup.pickupAddress ?? "", point, notes: pickup.pickupNotes ?? "", name: pickup.pickupName ?? "",
        airport: Boolean(airport), direction: airport?.direction, coverage
      } : undefined}
      financial={pago.precioEditable || pago.corregir ? {
        operation: pago.corregir ? "correctPayment" : "price",
        currency: reservation.currency,
        paymentCurrency: reservaPago?.currency,
        paymentAmount: reservaPago ? (reservaPago.amountCents / 100).toFixed(2) : undefined,
        paymentUpdatedAt: reservaPago?.updatedAt?.toISOString(),
        total: (reservation.totalCents / 100).toFixed(2),
        method: pago.metodo,
        reference: reservation.payment?.externalRef ?? ""
      } : undefined} />
  );
}
