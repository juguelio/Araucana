import { canRegisterManualPayment, canCorrectManualPayment } from "@/lib/booking/admin-price";
import { privateItinerarySchema, privateLegLabel } from "./private-itinerary";
import { privateStopsSchema } from "./private-transfer";
import { prisma } from "@/lib/db/prisma";
import { butacasParaAeropuerto, rangoDelDia } from "./booking";
import type { Prisma } from "@prisma/client";
import { VUELOS_QUE_NO_SE_OFRECEN } from "./offered-flights";
import type { ServiceOrderFlight, ServiceOrderReservationInput } from "./service-order";

/**
 * El vuelo y los que hace la misma camioneta en la misma vuelta (`pickupGroupId`): pedir la hoja de
 * cualquiera de ellos trae la orden de todos juntos (panel, Excel y link del chofer).
 */
export async function vuelosDelGrupo(flightId: string, db: Pick<Prisma.TransactionClient, "flight"> = prisma): Promise<string[]> {
  const vuelo = await db.flight.findUnique({ where: { id: flightId }, select: { pickupGroupId: true } });
  if (!vuelo?.pickupGroupId) return [flightId];
  const grupo = await db.flight.findMany({ where: { pickupGroupId: vuelo.pickupGroupId }, select: { id: true } });
  return [...new Set([flightId, ...grupo.map((miembro) => miembro.id)])];
}

function camposDeVuelo(soloRecorrido: boolean) {
  return {
    id: true, number: true, airline: true, direction: true, scheduledAt: true, estimatedAt: true, source: true,
    pickupStartInitialAt: true, pickupStartOverrideAt: true, pickupGroupId: true,
    assignments: {
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true, privateReservationId: true,
        vehicle: { select: { id: true, name: true, internalNumber: true, _count: { select: { seats: true } } } },
        driver: { select: { id: true, name: !soloRecorrido, email: !soloRecorrido } }
      }
    }
  } satisfies Prisma.FlightSelect;
}

function vueloDeOrden({ assignments, ...vuelo }: Prisma.FlightGetPayload<{ select: ReturnType<typeof camposDeVuelo> }>,
  privateReservationId: string | null): ServiceOrderFlight {
  return {
    ...vuelo,
    vehicles: assignments.filter(a => a.privateReservationId === privateReservationId).map(({ id, vehicle, driver }) => ({
      assignmentId: id, vehicleId: vehicle.id, name: vehicle.name, internalNumber: vehicle.internalNumber,
      seats: butacasParaAeropuerto(vehicle._count.seats),
      driver: driver ? (driver.name ?? driver.email) : null, driverId: driver?.id ?? null
    }))
  };
}

/**
 * Reservas de aeropuerto de un día, con lo que necesita la orden de servicio del chofer.
 *
 * El día se busca por `AirportReservationDetails.serviceDate` (la fecha del servicio que eligió el
 * pasajero), no por `createdAt`: la hoja es de las reservas que viajan ese día, sin importar cuándo
 * se cargaron. Las canceladas quedan afuera —no se le entregan al chofer— pero las que están con el
 * pago pendiente sí entran: el chofer cobra contra esa hoja.
 */
export async function getAirportServiceOrderInputs(
  date: string,
  flightId?: string | null,
  { soloVuelosOperativos = false, vuelos, soloRecorrido = false }: { soloVuelosOperativos?: boolean; vuelos?: string[]; soloRecorrido?: boolean } = {},
  db: Pick<Prisma.TransactionClient, "flight" | "reservation"> = prisma
) {
  const { desde, hasta } = rangoDelDia(date);
  const flightIds = vuelos ?? (flightId ? await vuelosDelGrupo(flightId, db) : null);

  const selectVuelo = camposDeVuelo(soloRecorrido);
  const consultaReservas = db.reservation.findMany({
    where: {
      bookingMode: "AIRPORT",
      status: { not: "CANCELLED" },
      airportDetails: {
        is: {
          serviceDate: { gte: desde, lt: hasta },
          ...(flightIds ? { flightId: { in: flightIds } } : {}),
          ...(soloVuelosOperativos ? { flight: { is: { status: { notIn: ["CANCELLED", "DIVERTED"] } } } } : {})
        }
      }
    },
    orderBy: [{ createdAt: "asc" }],
    select: {
      id: true, code: true, status: true, referredBy: !soloRecorrido, totalCents: true, currency: true, passengerCount: true,
      passenger: soloRecorrido ? false : { select: { firstName: true, lastName: true, phone: true, documentType: true, documentId: true } },
      payment: soloRecorrido ? false : { select: { status: true, method: true, provider: true, amountCents: true, currency: true } },
      airportDetails: {
        select: {
          id: true, isPrivate: true, referenceName: !soloRecorrido, privateStops: true, privateItinerary: !soloRecorrido, direction: true, flightNumber: true, offlinePickupPending: true,
          pickupName: true, pickupAddress: true, pickupNotes: !soloRecorrido, pickupLatitude: true, pickupLongitude: true,
          assignmentId: true, routePosition: true,
          flight: { select: selectVuelo }
        }
      }
    }
  });

  const [reservas, asignados] = await Promise.all([
    consultaReservas,
    db.flight.findMany({
      where: {
        scheduledAt: { gte: desde, lt: hasta },
        ...(flightIds ? { id: { in: flightIds } } : {}),
        assignments: { some: { privateReservationId: null } },
        status: { notIn: ["CANCELLED", "DIVERTED"] },
        source: { not: "RETIRADO" },
        number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] }
      },
      orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
      select: selectVuelo
    })
  ]);

  const reservations = reservas.flatMap((reserva): ServiceOrderReservationInput[] => {
    const detalle = reserva.airportDetails;
    if (!detalle) return [];

    return [
      {
        code: reserva.code,
        reservationId: reserva.id,
        paymentOperation: canRegisterManualPayment(reserva.status, reserva.totalCents, reserva.payment) ? "register"
          : reserva.totalCents > 0 && canCorrectManualPayment(reserva.status, reserva.payment) ? "edit" : undefined,
        referenceName: detalle.referenceName,
        privateOrderId: detalle.isPrivate ? detalle.id : null,
        privateItinerary: detalle.isPrivate && detalle.privateItinerary
          ? privateItinerarySchema.parse(detalle.privateItinerary).map(privateLegLabel) : undefined,
        privateStops: detalle.isPrivate ? privateStopsSchema.parse(detalle.privateStops) : undefined,
        // Quién derivó la venta (#109): lo carga el panel y el chofer lo lee en su hoja.
        referredBy: reserva.referredBy,
        totalCents: reserva.totalCents,
        currency: reserva.currency,
        passengerCount: reserva.passengerCount,
        paymentStatus: reserva.payment?.status ?? null,
        paidAmountCents: reserva.payment?.amountCents,
        paidCurrency: reserva.payment?.currency,
        paymentMethod: reserva.payment?.method ?? null,
        direction: detalle.direction,
        flightNumber: detalle.flightNumber,
        pickupName: detalle.pickupName,
        pickupAddress: detalle.pickupAddress,
        pickupNotes: detalle.offlinePickupPending ? [detalle.pickupNotes, "Punto de retiro por verificar"].filter(Boolean).join(" · ") : detalle.pickupNotes,
        pickupLatitude: detalle.pickupLatitude,
        pickupLongitude: detalle.pickupLongitude,
        assignmentId: detalle.assignmentId,
        routePosition: detalle.routePosition,
        passenger: {
          firstName: reserva.passenger?.firstName ?? "",
          lastName: reserva.passenger?.lastName ?? "",
          phone: reserva.passenger?.phone ?? "",
          documentType: reserva.passenger?.documentType ?? "",
          documentId: reserva.passenger?.documentId ?? ""
        },
        flight: detalle.flight ? vueloDeOrden(detalle.flight, detalle.isPrivate ? reserva.id : null) : null
      }
    ];
  });
  return { reservations, vuelosAsignados: asignados.map(vuelo => vueloDeOrden(vuelo, null)) };
}
