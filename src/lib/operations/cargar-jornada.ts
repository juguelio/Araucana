import { prisma } from "@/lib/db/prisma";
import { reliableEstimate } from "@/lib/airport/data-quality";
import { airportServiceWindow } from "@/lib/airport/service-window";
import { airportWindowCandidates } from "@/lib/airport/window-query";
import { VUELOS_QUE_NO_SE_OFRECEN } from "@/lib/airport/offered-flights";
import { pasajerosOcupados } from "@/lib/airport/booking";
import { privateStopsSchema } from "@/lib/airport/private-transfer";
import { CHAPELCO_BOOKING_MODE, chapelcoActiveReservationStatuses } from "@/lib/chapelco/constants";
import { leerTurno } from "@/lib/school-runs/dia";
import { schoolTripWindow } from "@/lib/driver/school-trip-conflicts";
import { legSchema, localDateTime, type Leg } from "@/lib/special-trips/data";
import { HIDDEN_DEPARTURE_STATUSES, dayRange } from "./day-board";
import { serviciosDeJornada, type EntradaJornada, type ServicioDeJornada } from "./jornada";

// Las mismas que oculta Salidas del día: canceladas y la salida «Inactiva / cerrada» (una ruta que todavía no abrió).
const ACTIVA = { notIn: [...HIDDEN_DEPARTURE_STATUSES] };
const diaDe = (fecha: Date) => fecha.toISOString().slice(0, 10);

/** La Jornada entre `desde` y `hasta` (YYYY-MM-DD, Argentina, ambos incluidos). Ver `jornada.ts`. */
export async function cargarJornada(desde: string, hasta = desde): Promise<ServicioDeJornada[]> {
  const inicio = dayRange(desde).from;
  const fin = dayRange(hasta).to;
  const primerDia = new Date(`${desde}T00:00:00Z`);
  const ultimoDia = new Date(`${hasta}T00:00:00Z`);

  const [salidas, vuelos, viajes, chapelco, escolares] = await Promise.all([
    prisma.schedule.findMany({
      where: { departureAt: { lt: fin }, arrivalAt: { gt: inicio }, status: ACTIVA },
      select: {
        id: true, departureAt: true, arrivalAt: true, vehicleId: true, driverId: true,
        route: { select: { from: true, to: true } },
        extraUnits: { select: { vehicleId: true, driverId: true } },
        reservations: { where: { status: { notIn: ["CANCELLED"] } }, select: { passengerCount: true } }
      }
    }),
    prisma.flight.findMany({
      where: { ...airportWindowCandidates(inicio, fin), source: { not: "RETIRADO" }, number: { notIn: [...VUELOS_QUE_NO_SE_OFRECEN] } },
      select: {
        id: true, number: true, direction: true, source: true, scheduledAt: true, estimatedAt: true, pickupStartInitialAt: true, pickupStartOverrideAt: true, status: true,
        reservations: { select: { isPrivate: true, privateStops: true, reservationId: true,
          reservation: { select: { passengerCount: true, status: true, passenger: { select: { lastName: true } } } } } },
        assignments: { select: { vehicleId: true, driverId: true, privateReservationId: true } }
      }
    }),
    prisma.specialTrip.findMany({
      where: {
        status: { not: "CANCELLED" },
        OR: [
          { serviceDate: { gte: primerDia, lte: ultimoDia } },
          { serviceDate: { lt: primerDia }, endDate: { gte: primerDia } },
          { assignments: { some: { startsAt: { lt: fin }, endsAt: { gt: inicio } } } }
        ]
      },
      select: { id: true, client: true, passengers: true, legs: true, serviceDate: true, endDate: true,
        assignments: { select: { vehicleId: true, driverId: true, coDriverId: true, startsAt: true, endsAt: true } } }
    }),
    prisma.chapelcoOperationDay.findMany({
      where: { serviceDate: { gte: primerDia, lte: ultimoDia } },
      select: { routeId: true, serviceDate: true, status: true,
        vehicleDuties: { where: { status: "ACTIVE" }, select: { vehicleId: true, driverId: true } } }
    }),
    prisma.schoolRun.findMany({
      where: { serviceDate: { gte: primerDia, lte: ultimoDia } },
      select: { id: true, serviceDate: true, routeName: true, shift: true, vehicleId: true, driverId: true,
        extraUnits: { select: { vehicleId: true, driverId: true } } }
    })
  ]);

  // Pasajeros de Chapelco por ruta y día (las reservas no dependen de que haya un día de operación cargado).
  const reservasChapelco = await prisma.reservation.findMany({
    where: { bookingMode: CHAPELCO_BOOKING_MODE, status: { in: [...chapelcoActiveReservationStatuses] },
      chapelcoDetails: { serviceDate: { gte: primerDia, lte: ultimoDia } } },
    select: { routeId: true, passengerCount: true, chapelcoDetails: { select: { serviceDate: true } } }
  });
  const chapelcoPorDia = new Map<string, EntradaJornada["chapelco"][number]>();
  // Un día de operación cancelado no es un servicio, aunque queden reservas activas: no pide nave.
  const cancelados = new Set(chapelco.filter((dia) => dia.status === "CANCELLED").map((dia) => `${dia.routeId}:${diaDe(dia.serviceDate)}`));
  for (const dia of chapelco) {
    if (dia.status === "CANCELLED") continue;
    chapelcoPorDia.set(`${dia.routeId}:${diaDe(dia.serviceDate)}`, { routeId: dia.routeId, dia: diaDe(dia.serviceDate), pasajeros: 0, unidades: dia.vehicleDuties });
  }
  for (const reserva of reservasChapelco) {
    if (!reserva.routeId || !reserva.chapelcoDetails) continue;
    const dia = diaDe(reserva.chapelcoDetails.serviceDate);
    const clave = `${reserva.routeId}:${dia}`;
    if (cancelados.has(clave)) continue;
    const actual = chapelcoPorDia.get(clave) ?? { routeId: reserva.routeId, dia, pasajeros: 0, unidades: [] };
    actual.pasajeros += reserva.passengerCount;
    chapelcoPorDia.set(clave, actual);
  }

  const tramos = (legs: unknown) => (Array.isArray(legs) ? legs : []).flatMap((leg) => legSchema.safeParse(leg).data ?? []);
  const instante = (texto: string, zona: Leg["zone"]) => {
    if (!texto) return null;
    const fecha = localDateTime(texto, zona);
    return fecha && !Number.isNaN(fecha.getTime()) ? fecha : null;
  };

  return serviciosDeJornada({
    salidas: salidas.map((salida) => ({
      id: salida.id, from: salida.route.from, to: salida.route.to, departureAt: salida.departureAt, arrivalAt: salida.arrivalAt,
      pasajeros: salida.reservations.reduce((total, reserva) => total + reserva.passengerCount, 0),
      vehicleId: salida.vehicleId, driverId: salida.driverId, extra: salida.extraUnits
    })),
    vuelos: vuelos.flatMap((vuelo) => {
      const ventana = airportServiceWindow({ ...vuelo, status: vuelo.status ?? undefined });
      if (ventana.startsAt >= fin || ventana.endsAt <= inicio || ["CANCELLED", "DIVERTED"].includes(vuelo.status)) return [];
      const activas = vuelo.reservations.filter((detalle) => detalle.reservation.status !== "CANCELLED");
      return [{
        id: vuelo.id, number: vuelo.number, direction: vuelo.direction, ventana,
        scheduledAt: vuelo.scheduledAt, estimatedAt: reliableEstimate(vuelo),
        pasajeros: pasajerosOcupados(activas.filter((detalle) => !detalle.isPrivate).map((detalle) => detalle.reservation)),
        unidades: vuelo.assignments.filter((a) => !a.privateReservationId).map(({ vehicleId, driverId }) => ({ vehicleId, driverId })),
        privados: activas.filter((detalle) => detalle.isPrivate).map((detalle) => {
          const paradas = privateStopsSchema.safeParse(detalle.privateStops).data ?? [];
          return {
            reservationId: detalle.reservationId, // Sólo el apellido del titular: es lo que el Panel necesita para reconocer el privado.
            cliente: detalle.reservation.passenger.lastName || "Privado",
            pasajeros: detalle.reservation.passengerCount,
            paradas: paradas.map((parada) => parada.destination),
            unidades: vuelo.assignments.filter((a) => a.privateReservationId === detalle.reservationId)
              .map(({ vehicleId, driverId }) => ({ vehicleId, driverId }))
          };
        })
      }];
    }),
    viajes: viajes.map((viaje) => {
      const lista = tramos(viaje.legs);
      const primero = lista[0], ultimo = lista.at(-1);
      return {
        id: viaje.id, cliente: viaje.client, pasajeros: viaje.passengers ?? 0,
        origen: primero?.origin ?? null, destino: ultimo?.destination ?? null,
        salida: primero ? instante(primero.departure, primero.zone) : null,
        llegada: ultimo ? instante(ultimo.arrival, ultimo.arrivalZone ?? ultimo.zone) : null,
        primerDia: diaDe(viaje.serviceDate), ultimoDia: diaDe(viaje.endDate ?? viaje.serviceDate),
        asignaciones: viaje.assignments
      };
    }),
    chapelco: [...chapelcoPorDia.values()],
    escolares: escolares.map((escolar) => {
      const dia = diaDe(escolar.serviceDate);
      return {
        id: escolar.id, dia, nombre: escolar.routeName, turnoDeclarado: leerTurno(escolar.shift).etiqueta, ventana: schoolTripWindow(dia, escolar.shift),
        unidades: [...(escolar.vehicleId ? [{ vehicleId: escolar.vehicleId, driverId: escolar.driverId }] : []), ...escolar.extraUnits]
      };
    })
  });
}
