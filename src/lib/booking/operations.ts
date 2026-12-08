import { extraUnitsCountInclude, scheduleSeatCount, scheduleVehicles } from "./schedule-units";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { camposHorarioDeVuelo, horaEfectivaDelVuelo } from "@/lib/airport/effective-time";
import { ADMIN_PAYMENT_QUEUES, adminReservationWhere, type AdminPaymentQueue } from "./admin-filters";

/**
 * Lo que hay que hacer hoy en la oficina, en una sola lectura: comprobantes subidos esperando
 * validación, comprobantes rechazados a los que hay que volver a pedirles el pago, las salidas que
 * vienen con su ocupación y los vuelos que tienen pasajeros pero ninguna unidad asignada.
 *
 * Cada número sale de una query; el panel no inventa métricas. Los items son una muestra corta
 * (la lista completa vive en el listado filtrado al que linkea cada tarjeta).
 */

export type AdminReceiptRow = {
  code: string;
  passenger: string;
  amountCents: number;
  currency: string;
  uploadedAt: Date | null;
};

export type AdminUpcomingDeparture = {
  id: string;
  routeLabel: string;
  departureAt: Date;
  occupied: number;
  capacity: number;
  vehicle: string;
};

export type AdminOperationsSummary = {
  receiptsPending: { count: number; items: AdminReceiptRow[] };
  receiptsRejected: { count: number; items: AdminReceiptRow[] };
  upcomingDepartures: AdminUpcomingDeparture[];
  /** Vuelos que quedan hoy (día argentino) con pasajeros y sin unidad. */
  flightsWithoutVehicle: number;
  /** Los mismos vuelos después de hoy: cuántos son y desde qué día (dd/mm). */
  flightsWithoutVehicleProximos: { count: number; desde: string | null };
};

/** Cuántos items trae cada cola en el panel; el resto se ve entrando a la lista filtrada. */
export const ADMIN_OPERATIONS_SAMPLE = 4;

const receiptSelect = {
  code: true,
  passenger: { select: { firstName: true, lastName: true } },
  totalCents: true,
  currency: true,
  payment: { select: { receiptUploadedAt: true, updatedAt: true } }
} satisfies Prisma.ReservationSelect;

const DESFASE_AR = 3 * 3600 * 1000;

/**
 * Mañana a las 00:00 en Argentina, expresado como instante UTC.
 * La tarjeta dice «Vuelos de hoy» y contaba todo el futuro: 20 vuelos repartidos en 13 días, con 0
 * hoy. El día se corta con el huso de la operación, no con el del servidor.
 */
function finDelDiaArgentino(now: Date): Date {
  const enArgentina = new Date(now.getTime() - DESFASE_AR);
  const mananaUtc = Date.UTC(
    enArgentina.getUTCFullYear(),
    enArgentina.getUTCMonth(),
    enArgentina.getUTCDate() + 1
  );
  return new Date(mananaUtc + DESFASE_AR);
}

/** dd/mm del día argentino, para decir desde cuándo hay vuelos sin unidad. */
function formatoDiaCorto(fecha: Date): string {
  const dia = new Date(fecha.getTime() - DESFASE_AR);
  const dd = String(dia.getUTCDate()).padStart(2, "0");
  const mm = String(dia.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}`;
}

function receiptQueueWhere(queue: AdminPaymentQueue): Prisma.ReservationWhereInput {
  // Se reusa el mismo `where` que el listado para que el número de la tarjeta coincida con la
  // cantidad de filas que aparecen al hacer click.
  return adminReservationWhere({ payment: queue });
}

function toReceiptRow(reservation: {
  code: string;
  passenger: { firstName: string; lastName: string };
  totalCents: number;
  currency: string;
  payment: { receiptUploadedAt: Date | null } | null;
}): AdminReceiptRow {
  return {
    code: reservation.code,
    passenger: `${reservation.passenger.firstName} ${reservation.passenger.lastName}`.trim(),
    amountCents: reservation.totalCents,
    currency: reservation.currency,
    uploadedAt: reservation.payment?.receiptUploadedAt ?? null
  };
}

export async function getAdminOperationsSummary(now = new Date()): Promise<AdminOperationsSummary> {
  // Las colas se nombran, no se desestructuran: el orden del array es el de la pantalla y sumar una
  // cola nueva (19-nov: «pago por confirmar») no puede cambiar qué cuenta cada tarjeta.
  const pending: AdminPaymentQueue = "receipt-pending";
  const rejected: AdminPaymentQueue = "rejected";

  // Un vuelo demorado puede seguir pendiente aunque ya haya pasado su hora programada.
  const vueloSinUnidad = {
    // Neuquén está fuera de la oferta (pedido del cliente, 14-nov): que una reserva vieja sobre un AJ
    // no siga generando una alerta de «vuelo sin unidad».
    number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] },
    assignments: { none: {} },
    reservations: { some: { reservation: { status: { not: "CANCELLED" as const } } } }
  } satisfies Prisma.FlightWhereInput;
  const finDeHoy = finDelDiaArgentino(now);

  const [pendingCount, pendingRows, rejectedCount, rejectedRows, departures, vuelosSinUnidad] = await Promise.all([
    prisma.reservation.count({ where: receiptQueueWhere(pending) }),
    prisma.reservation.findMany({
      where: receiptQueueWhere(pending),
      // Primero el comprobante que espera hace más tiempo: es la cola, no una lista de novedades.
      orderBy: [{ payment: { receiptUploadedAt: "asc" } }, { createdAt: "asc" }],
      take: ADMIN_OPERATIONS_SAMPLE,
      select: receiptSelect
    }),
    prisma.reservation.count({ where: receiptQueueWhere(rejected) }),
    prisma.reservation.findMany({
      where: receiptQueueWhere(rejected),
      orderBy: { updatedAt: "asc" },
      take: ADMIN_OPERATIONS_SAMPLE,
      select: receiptSelect
    }),
    prisma.schedule.findMany({
      where: { departureAt: { gte: now }, status: { in: ["OPEN", "DOCUMENTATION"] } },
      orderBy: { departureAt: "asc" },
      take: ADMIN_OPERATIONS_SAMPLE,
      select: {
        id: true,
        departureAt: true,
        route: { select: { from: true, to: true } },
        vehicle: { select: { name: true, _count: { select: { seats: true } } } },
        extraUnits: extraUnitsCountInclude,
        reservations: { select: { passengerCount: true, status: true } }
      }
    }),
    prisma.flight.findMany({
      where: { ...vueloSinUnidad, OR: [{ scheduledAt: { gte: now } }, { estimatedAt: { gte: now } }] },
      select: camposHorarioDeVuelo
    })
  ]);

  let flightsWithoutVehicle = 0;
  let flightsProximos = 0;
  let proximoVuelo: Date | null = null;
  for (const vuelo of vuelosSinUnidad) {
    const hora = horaEfectivaDelVuelo(vuelo);
    if (hora < now) continue;
    if (hora < finDeHoy) {
      flightsWithoutVehicle++;
    } else {
      flightsProximos++;
      if (!proximoVuelo || hora < proximoVuelo) proximoVuelo = hora;
    }
  }

  return {
    receiptsPending: { count: pendingCount, items: pendingRows.map(toReceiptRow) },
    receiptsRejected: { count: rejectedCount, items: rejectedRows.map(toReceiptRow) },
    upcomingDepartures: departures.map((departure) => {
      const ocupadas = departure.reservations
        .filter((reservation) => reservation.status !== "CANCELLED")
        .reduce((suma, reservation) => suma + reservation.passengerCount, 0);
      return {
        id: departure.id,
        routeLabel: `${departure.route.from} → ${departure.route.to}`,
        departureAt: departure.departureAt,
        occupied: ocupadas,
        capacity: scheduleSeatCount(departure),
        vehicle: scheduleVehicles(departure).map((vehicle) => vehicle.name).join(" + ") || "Sin nave asignada"
      };
    }),
    flightsWithoutVehicle,
    flightsWithoutVehicleProximos: {
      count: flightsProximos,
      desde: proximoVuelo ? formatoDiaCorto(proximoVuelo) : null
    }
  };
}
