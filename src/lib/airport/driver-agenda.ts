import { groupAgendaByDriver } from "@/lib/admin/service-agenda";

type Assignment = {
  driverId: string | null;
  driver: { name: string | null; email: string } | null;
  vehicleId: string;
  vehicle: { name: string };
  privateReservationId: string | null;
};
type Unit = Pick<Assignment, "driverId" | "driver" | "privateReservationId"> & { vehicleId: string | null; vehicle: string };
type Flight = {
  id: string;
  pickupGroupId: string | null;
  assignments: Assignment[];
  reservations: { reservationId: string; isPrivate: boolean; reservation: { status: string } }[];
};

export function vuelosPorChofer<T extends Flight>(days: Map<string, T[]>, visible = (_flight: T) => true) {
  const services = Array.from(days, ([date, flights]) => {
    // La recorrida comparte las combis comunes, incluso si se filtró el vuelo que las asignó.
    const shared = new Map<string, Assignment[]>();
    for (const flight of flights) {
      if (!flight.pickupGroupId) continue;
      const group = shared.get(flight.pickupGroupId) ?? [];
      group.push(...flight.assignments.filter(a => !a.privateReservationId));
      shared.set(flight.pickupGroupId, group);
    }
    const rows = flights.filter(visible).map(flight => {
      const assignments = new Map(flight.assignments.map(a => [a.vehicleId, a]));
      for (const a of shared.get(flight.pickupGroupId ?? "") ?? []) {
        if (!assignments.has(a.vehicleId)) assignments.set(a.vehicleId, a);
      }
      const units: Unit[] = Array.from(assignments.values(), a => ({
        driverId: a.driverId, driver: a.driver, vehicleId: a.vehicleId, vehicle: a.vehicle.name, privateReservationId: a.privateReservationId
      }));
      const pending = flight.reservations.some(r => r.reservation.status !== "CANCELLED" &&
        !units.some(u => u.privateReservationId === (r.isPrivate ? r.reservationId : null)));
      if (!units.length || pending) units.push({ driverId: null, driver: null, vehicleId: null, vehicle: "Sin nave asignada", privateReservationId: null });
      return { flight, units, first: false };
    });
    return [date, rows] as const;
  });
  const drivers = groupAgendaByDriver(new Map(services), ({ driver }) => driver?.name?.trim() || driver?.email || "Sin chofer");
  // Sólo la primera tarjeta de cada vuelo recibe el ancla y abre el modal al volver de coordinar.
  const seen = new Set<string>();
  for (const driver of drivers) {
    for (const rows of driver.dias.values()) {
      for (const row of rows) {
        row.first = !seen.has(row.flight.id);
        seen.add(row.flight.id);
      }
    }
  }
  return drivers;
}
