"use server";

import { editVersion } from "@/lib/booking/edit-version";
import { privateStopsSchema } from "@/lib/airport/private-transfer";
import { editedAirportCharges } from "@/lib/airport/leg-quote";
import { getAirportCoverage } from "@/lib/airport/pickup-zone-settings";
import { getAirportExtras } from "@/lib/airport/extras-settings";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { DISABILITY_DOCUMENT_PROVIDER, DISABILITY_PENDING_STATUS } from "@/lib/booking/disability-fare";
import { reservationPriceBasis } from "@/lib/booking/reservation-edit";
import { prisma } from "@/lib/db/prisma";

export async function leerPasajeroDeFila(code: string) {
  await getCurrentReservationsUserOrRedirect();
  const reservation = await prisma.reservation.findUnique({
    where: { code },
    select: {
      id: true, updatedAt: true, chapelcoDetails: { select: { updatedAt: true } },
      bookingMode: true, status: true, passengerCount: true, halfFareCount: true, freeFareCount: true,
      currency: true, totalCents: true, boardingStop: true, dropoffStop: true,
      route: { select: { from: true, to: true, priceCents: true, currency: true, stops: true } },
      passenger: { select: { firstName: true, lastName: true, email: true, phone: true, documentType: true, documentId: true, nationality: true } },
      airportDetails: { select: {
        updatedAt: true, isPrivate: true, privateStops: true, flightId: true, pickupName: true, pickupAddress: true, pickupLatitude: true, pickupLongitude: true,
        sportsLuggageCount: true, sportsLuggageUnitCents: true,
        zoneExtraCents: true, paihuenFareCents: true, paihuenUnitCents: true
      } },
      payment: { select: { updatedAt: true, provider: true, status: true, receiptBlobPathname: true } }
    }
  });
  if (!reservation) return null;
  const { passenger, passengerCount, halfFareCount, freeFareCount, currency, totalCents, payment, airportDetails, route } = reservation;
  const isPrivate = Boolean(airportDetails?.isPrivate);
  const stops = isPrivate ? privateStopsSchema.safeParse(airportDetails?.privateStops) : null;
  const singlePassenger = payment?.provider === DISABILITY_DOCUMENT_PROVIDER || reservation.status === DISABILITY_PENDING_STATUS;
  let countLock = "";
  if (reservation.status === "CANCELLED") countLock = "La reserva está cancelada.";
  else if (singlePassenger) countLock = "Esta tarifa corresponde a un solo pasajero.";
  else if (isPrivate && (!stops?.success || !airportDetails?.flightId)) countLock = "Revisá las paradas y el vuelo en la ficha del traslado privado.";
  else if (!isPrivate && payment?.status === "PENDING" && payment.receiptBlobPathname) countLock = "Validá el comprobante pendiente para cambiar las cantidades.";
  const price = route && route.currency === currency && !isPrivate ? reservationPriceBasis({ ...reservation, route }) : null;
  let charges;
  if (price && airportDetails && !countLock) {
    const [coverage, extras] = await Promise.all([getAirportCoverage(), getAirportExtras()]);
    const { pickupName, pickupAddress, pickupLatitude, pickupLongitude } = airportDetails;
    charges = editedAirportCharges(price, { currency, name: pickupName, label: pickupAddress,
      point: pickupLatitude !== null && pickupLongitude !== null ? [pickupLatitude, pickupLongitude] : null
    }, { address: false, name: false }, coverage, extras);
  }
  return {
    editVersion: editVersion(reservation), passenger, passengerCount, halfFareCount, freeFareCount, currency, totalCents, countLock,
    airport: reservation.bookingMode === "AIRPORT", paid: payment?.status === "APPROVED", isPrivate,
    stops: stops?.success ? stops.data.map(({ destination, passengers }) => ({ destination, passengers })) : [],
    price, charges
  };
}
