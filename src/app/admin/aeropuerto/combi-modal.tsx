import type { Prisma } from "@prisma/client";
import { butacasParaAeropuerto } from "@/lib/airport/capacity";
import { prisma } from "@/lib/db/prisma";
import type { ChoferOpcion } from "@/components/asignar-flota/selector-nave-chofer";
import type { NaveElegible } from "./nave-buscador";

import { nombreDeChofer } from "./combi-fields";
import { papelesDeChofer } from "@/lib/fleet/papeles";
export { CombiDelVueloModal, nombreDeChofer } from "./combi-fields";

type ChoferElegible = ChoferOpcion;

/** Lo que necesita el modal de un vuelo: sus combis (con butacas y chofer) y sus pasajeros. */
export const INCLUDE_COMBIS_DEL_VUELO = {
  reservations: { include: { reservation: { select: { passengerCount: true, status: true, shortCode: true } } } },
  assignments: { orderBy: { createdAt: "asc" }, include: { vehicle: { include: { seats: true } }, driver: { select: { id: true, name: true, email: true } } } }
} satisfies Prisma.FlightInclude;

export type VueloConCombis = Prisma.FlightGetPayload<{ include: typeof INCLUDE_COMBIS_DEL_VUELO }>;

/** Naves (sin utilitarios) y choferes activos para elegir en el modal. */
export async function opcionesDeNave() {
  const vehicles = await prisma.vehicle.findMany({
    where: { isActive: true, kind: { not: "UTILITARIO" } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, internalNumber: true, licensePlate: true, technicalInspectionDueAt: true, rtoDueAt: true, policyDueAt: true, _count: { select: { seats: true } } }
  });
  return vehicles.map(({ _count, ...vehicle }) => ({ ...vehicle, seats: butacasParaAeropuerto(_count.seats) }));
}

export async function opcionesDeCombi(): Promise<{ naves: NaveElegible[]; choferes: ChoferElegible[] }> {
  const [naves, choferes] = await Promise.all([
    opcionesDeNave(),
    prisma.user.findMany({
      where: { role: "DRIVER", isActive: true },
      orderBy: [{ name: "asc" }, { email: "asc" }],
      select: { id: true, name: true, email: true, driverProfile: { select: { licenseCategory: true, licenseExpiresAt: true, criminalRecordExpiresAt: true } } }
    })
  ]);
  return { naves, choferes: choferes.map(chofer => ({ id: chofer.id, label: nombreDeChofer(chofer), email: chofer.email, ...papelesDeChofer(chofer) })) };
}

/** «Sprinter 1 (15) · Ramón Paz»: las combis del vuelo con su chofer, como se ven en el botón. */
/**
 * Rótulo corto para la tarjeta: con una combi, la combi y su chofer; con varias (una recorrida con dos
 * trafics), sólo cuántas y cuáles, para que entre en el renglón. El detalle completo va en el `title`.
 */
export function combisCortas(vuelo: VueloConCombis) {
  if (vuelo.assignments.length <= 1) return combisDelVuelo(vuelo);
  // Con tres o más los nombres ya no entran: sólo cuántas (el detalle está en el title y en el modal).
  if (vuelo.assignments.length > 2) return `${vuelo.assignments.length} combis`;
  return `${vuelo.assignments.length} combis: ${vuelo.assignments.map((a) => a.vehicle.name).join(" + ")}`;
}

export function combisDelVuelo(vuelo: VueloConCombis) {
  return vuelo.assignments
    .map((a) => `${a.vehicle.name} (${butacasParaAeropuerto(a.vehicle.seats.length)})${a.privateReservationId ? " · privada" : ""} · ${a.driver ? nombreDeChofer(a.driver) : "sin chofer"}`)
    .join(" · ");
}

/**
 * El modal «Combi del vuelo»: las combis ya asignadas (cambiar chofer o quitar) y el formulario para
 * sumar una nave con su chofer, los dos con buscador. Lo usan la tarjeta del vuelo en Aeropuerto y
 * cada orden de servicio. `volverAOrden` (la query de la orden) hace que, al guardar, se vuelva a la
 * orden en vez de al tablero de aeropuerto.
 */
/**
 * Las combis de toda la recorrida, para verlas y manejarlas desde cualquiera de sus vuelos: la unión de
 * las de cada vuelo (una por nave, la del propio vuelo primero) y los pasajeros de todos. Asignar,
 * cambiar el chofer o quitar ya actúan sobre toda la recorrida (`assignVehicleAction`,
 * `removeAssignmentAction`). Un vuelo sin recorrida queda igual.
 */
export function vueloDeLaRecorrida(vuelo: VueloConCombis, companeros: VueloConCombis[]): VueloConCombis {
  if (!companeros.length) return vuelo;
  const assignments = [...vuelo.assignments];
  for (const asignacion of companeros.flatMap((otro) => otro.assignments)) {
    if (!assignments.some((propia) => propia.vehicleId === asignacion.vehicleId)) assignments.push(asignacion);
  }
  return { ...vuelo, assignments, reservations: [...vuelo.reservations, ...companeros.flatMap((otro) => otro.reservations)] };
}

export function vueloParaSelector({ id, number, direction, status, scheduledAt, estimatedAt, source, pickupStartOverrideAt, pickupStartInitialAt, pickupGroupId, assignments, reservations }: VueloConCombis) {
  return {
    id, number, direction, status, scheduledAt, estimatedAt, source, pickupStartOverrideAt, pickupStartInitialAt, pickupGroupId,
    reservations: reservations.map(({ id, flightId, isPrivate, reservationId, reservation }) => ({ id, flightId, isPrivate, reservationId, reservation })),
    assignments: assignments.map(({ id, vehicleId, privateReservationId, driverId, flightId, driver, vehicle }) => ({
      id, vehicleId, privateReservationId, driverId, flightId, driver,
      vehicle: { id: vehicle.id, name: vehicle.name, internalNumber: vehicle.internalNumber, licensePlate: vehicle.licensePlate, seats: vehicle.seats.map(({ id }) => ({ id })) }
    }))
  };
}
