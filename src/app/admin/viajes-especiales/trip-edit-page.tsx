import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { butacasParaAeropuerto } from "@/lib/airport/capacity";
import { getAirportFares } from "@/lib/airport/fares";
import { prisma } from "@/lib/db/prisma";
import { emptyLeg, legSchema, localInput, paymentSchema, type Leg } from "@/lib/special-trips/data";
import { prepareLegMapForEdit } from "@/lib/special-trips/map-coordinates";
import { TripForm } from "./trip-form";
import { papelesDeChofer } from "@/lib/fleet/papeles";

type Regreso = { origen: string; destino: string; salida: string; nave: string; chofer: string };
type TripPageProps = {
  id?: string;
  embedded?: boolean;
  initialDate?: string | null;
  initialLeg?: Partial<Leg>;
  regreso?: Regreso;
  clienteInicial?: string;
};

export async function TripEditPage({ id, embedded, initialDate, initialLeg, regreso, clienteInicial }: TripPageProps) {
  const user = await getCurrentReservationsUserOrRedirect();
  const trip = id ? await prisma.specialTrip.findUnique({
    where: { id }, include: { assignments: { orderBy: { startsAt: "asc" } } }
  }) : null;
  if (!trip && id) notFound();
  const [vehicles, drivers, clients, fares] = await Promise.all([
    prisma.vehicle.findMany({
      where: { OR: [{ isActive: true, kind: { not: "UTILITARIO" } }, { id: { in: trip?.assignments.map((a) => a.vehicleId) ?? [] } }] },
      orderBy: { name: "asc" }, select: { _count: { select: { seats: true } }, id: true, name: true, internalNumber: true, licensePlate: true, rtoDueAt: true, technicalInspectionDueAt: true, policyDueAt: true }
    }),
    prisma.user.findMany({
      where: { OR: [{ role: "DRIVER", isActive: true }, { id: { in: trip?.assignments.flatMap((a) => [a.driverId, a.coDriverId].filter((id): id is string => !!id)) ?? [] } }] },
      orderBy: { name: "asc" }, select: { id: true, name: true, email: true, driverProfile: { select: { licenseCategory: true, licenseExpiresAt: true, criminalRecordExpiresAt: true } } }
    }),
    prisma.referralAgency.findMany({
      orderBy: { name: "asc" }, select: { name: true, legalName: true, cuit: true, contactName: true, phone: true }
    }),
    !id && embedded ? getAirportFares() : undefined
  ]);
  const nave = vehicles.find((v) => v.id === regreso?.nave);
  const sugerencia = regreso && nave ? { vehicleId: nave.id, driverId: drivers.find((d) => d.id === regreso.chofer)?.id ?? "" } : undefined;
  const editor = <>
    {regreso && <p className="flights-note">Regreso desde {regreso.origen}{nave && ` · Nave sugerida: ${nave.name}`}. Revisá el horario de salida y confirmá la asignación en «Naves y choferes».</p>}
    <TripForm fares={fares} sugerencia={sugerencia} key={trip?.id ?? JSON.stringify(initialLeg ?? regreso ?? "new")} vehicles={vehicles.map(({ _count, ...vehicle }) => ({ ...vehicle, seats: butacasParaAeropuerto(_count.seats) }))} drivers={drivers.map((d) => ({ id: d.id, name: d.name ?? d.email, email: d.email, ...papelesDeChofer(d) }))} clients={clients}
      draft={{
        id: trip?.id ?? null, creationId: trip ? undefined : randomUUID(), version: trip?.updatedAt.toISOString() ?? null, client: trip?.client ?? clienteInicial ?? "",
        serviceDate: trip?.serviceDate.toISOString().slice(0, 10) ?? initialDate ?? "",
        endDate: trip?.endDate?.toISOString().slice(0, 10) ?? "",
        startMinutes: trip?.startMinutes ?? null,
        status: trip?.status ?? "PENDING", contact: trip?.contact, contactName: trip?.contactName,
        cancellationReason: trip?.cancellationReason,
        contactPhone: trip?.contactPhone, passengers: trip?.passengers, notes: trip?.notes,
        legs: trip ? z.array(legSchema).parse(trip.legs).map(prepareLegMapForEdit) : [{ ...emptyLeg, ...initialLeg }],
        assignments: trip?.assignments.map((a) => ({ vehicleId: a.vehicleId, driverId: a.driverId ?? "", coDriverId: a.coDriverId ?? "", start: localInput(a.startsAt), end: localInput(a.endsAt) })) ?? [],
        billingMode: trip?.billingMode ?? "UNKNOWN", currency: trip?.currency ?? "ARS",
        total: trip?.totalCents == null ? "" : (trip.totalCents / 100).toFixed(2),
        payments: trip ? z.array(paymentSchema).parse(trip.payments) : [], supplier: trip?.supplier, invoice: trip?.invoice,
        invoiceDate: trip?.invoiceDate?.toISOString().slice(0, 10), paymentStatus: trip?.paymentStatus
      }} />
  </>;
  if (embedded) return editor;
  return <AdminShell title={trip ? "Editar viaje especial" : "Nuevo viaje especial"} eyebrow={trip?.client} role={user.role}
    action={<Link className="ghost-button" href={trip ? `/admin/viajes-especiales/${trip.id}` : "/admin/viajes-especiales"}>{trip ? "Volver al detalle" : "Volver a Viajes especiales"}</Link>}>
    {editor}
  </AdminShell>;
}
