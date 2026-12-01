export const schoolUnitDetails = {
  orderBy: { id: "asc" },
  include: { driver: { select: { name: true, email: true } }, vehicle: { select: { id: true, name: true, internalNumber: true, licensePlate: true } } }
} as const;

export function schoolCrewLabel(unit: { vehicle: { name: string } | null; driver: { name: string | null; email: string } | null }) {
  return (unit.vehicle?.name ?? "Sin nave") + " · " + (unit.driver?.name || unit.driver?.email || "Sin chofer");
}
