import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { prisma } from "@/lib/db/prisma";
import { sumarDias } from "@/lib/school-runs/week";
import { BarraDelDia, Cifras, ROTULO_DE_SERVICIOS, textoDeAsignar } from "@/components/modulo/modulo";
import { TripActions } from "../trip-actions";
import { navesDelDia, salidaDelDia, salidaProgramada } from "@/lib/special-trips/dia";
import { itineraryByDate, readLegs } from "@/lib/special-trips/daily-plan";
import { statuses } from "@/lib/special-trips/data";
import { estadoDelDia, whereSolapa } from "@/lib/special-trips/rango";
import { NavesPendientes } from "../naves-pendientes";
import { TripCancellation } from "../trip-cancellation";
import { agendaHref, specialTripsPath as base } from "../view";
import { SpecialTripsViewTabs } from "../view-tabs";
import "../listado.css";
import { papelesDeChofer } from "@/lib/fleet/papeles";

export const metadata = { title: "Viajes especiales · Día · La Araucana" };

const fechaLarga = new Intl.DateTimeFormat("es-AR", { dateStyle: "full", timeZone: "UTC" });
const hora = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Salta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export default async function SpecialTripDayPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const raw = typeof params.fecha === "string" ? params.fecha : "";
  const clave = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : argentinaDateKey();
  const fecha = new Date(`${clave}T00:00:00Z`);
  const siguiente = new Date(+fecha + 86_400_000);
  const trips = await prisma.specialAgenda.findMany({
    where: whereSolapa(fecha, siguiente),
    orderBy: [{ serviceDate: "asc" }, { client: "asc" }, { id: "asc" }],
    include: {
      assignments: {
        orderBy: { startsAt: "asc" },
        select: { startsAt: true, endsAt: true, driverId: true, coDriverId: true, vehicle: { select: { name: true } }, driver: { select: { name: true, email: true } }, coDriver: { select: { name: true, email: true } } }
      }
    }
  });
  const [vehiculos, choferes] = await Promise.all([
    prisma.vehicle.findMany({ where: { isActive: true, kind: { not: "UTILITARIO" } }, orderBy: { name: "asc" }, select: { id: true, name: true, rtoDueAt: true, technicalInspectionDueAt: true, policyDueAt: true } }),
    prisma.user.findMany({ where: { role: "DRIVER", isActive: true }, orderBy: [{ name: "asc" }, { email: "asc" }], select: { id: true, name: true, email: true, driverProfile: { select: { licenseCategory: true, licenseExpiresAt: true, criminalRecordExpiresAt: true } } } })
  ]);

  // Activos en el día: los cancelados no cuentan como pendientes.
  const activos = trips.filter((trip) => ["PENDING", "CONFIRMED"].includes(trip.status));
  const sinNave = activos.filter((trip) => trip.assignments.length === 0).length;
  const sinChoferDia = activos.filter((trip) => trip.assignments.some(({ driverId }) => !driverId)).length;

  return (
    <AdminShell reservationContext={{ service: "especial", date: clave }} title="Viajes especiales" eyebrow={ROTULO_DE_SERVICIOS} role={user.role}>
      <SpecialTripsViewTabs active="dia" fecha={clave} params={params} />
      <BarraDelDia
        accion={`${base}/dia`}
        nombre="fecha"
        fecha={clave}
        anterior={`${base}/dia?fecha=${sumarDias(clave, -1)}`}
        siguiente={`${base}/dia?fecha=${sumarDias(clave, 1)}`}
      />
      <Cifras
        cifras={[
          { rotulo: "Viajes", valor: trips.length },
          { rotulo: "Pasajeros", valor: trips.reduce((total, trip) => total + (trip.passengers ?? 0), 0) },
          { rotulo: "Sin nave", valor: sinNave, alerta: sinNave > 0 },
          { rotulo: "Sin chofer", valor: sinChoferDia, alerta: sinChoferDia > 0 }
        ]}
      />
      <section id="listado-del-dia" className="plain-card admin-section">
        <div className="inline-actions" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>{fechaLarga.format(fecha)}</h2>
          <span className="muted">{trips.length} {trips.length === 1 ? "viaje" : "viajes"}</span>
        </div>
        {!trips.length ? <p className="muted">No hay viajes especiales para este día.</p> : (
          <div className="table-scroll modulo-lista-dia" role="region" aria-label="Viajes del día" tabIndex={0}>
            <table className="data-table">
              <thead><tr>{["Cliente", "Estado del día", "Destino", "Nave", "Chofer", "Pax", "Estado"].map((h) => <th key={h} scope="col">{h}</th>)}<th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>{trips.map((trip) => {
                const delDia = estadoDelDia(trip, fecha);
                const naves = navesDelDia(trip.assignments, clave);
                const choferesDelDia = [...new Set(trip.assignments.flatMap(({ driver, coDriver }) => [driver, coDriver].flatMap((quien) => quien ? [quien.name?.trim() || quien.email] : [])))];
                const sinChofer = trip.assignments.length > 0 && trip.assignments.some(({ driverId }) => !driverId);
                const legs = readLegs(trip.legs);
                const route = legs.some(leg => leg.legKind) ? itineraryByDate(trip, legs).get(clave) : undefined;
                const programada = salidaProgramada(trip.legs, clave);
                const salida = programada ?? salidaDelDia(trip.assignments, clave)?.startsAt;
                const pendiente = route?.departure === "A definir";
                return <tr key={trip.id}>
                  <td><Link className="table-link" href={agendaHref(trip)}>{trip.client}</Link></td>
                  <td>{delDia
                    ? [delDia, pendiente ? "Hora a definir" : programada && hora.format(programada)].filter(Boolean).join(" · ")
                    : pendiente ? "Hora a definir" : salida ? `Sale ${hora.format(salida)}` : "—"}</td>
                  <td>{route?.places.join(" → ") || trip.destinationSearch.trim().replace(/\s*\n\s*/g, " · ")}</td>
                  <td>{naves.length ? naves.join(", ") : <span className="vesp-falta-dato">Sin nave</span>}</td>
                  <td>{choferesDelDia.length ? choferesDelDia.join(", ") : naves.length ? <span className="vesp-falta-dato">Sin chofer</span> : "—"}{sinChofer && choferesDelDia.length ? <span className="vesp-falta-dato"> · falta uno</span> : null}</td>
                  <td>{trip.passengers ?? "—"}</td>
                  <td>{trip.reservationCode ? statuses[trip.status as keyof typeof statuses] : <TripActions id={trip.id} client={trip.client} status={trip.status}
                    version={trip.updatedAt.toISOString()} cancellationReason={trip.cancellationReason} compact
                    subtitle={[fechaLarga.format(fecha), trip.destinationSearch].filter(Boolean).join(" · ")} />}</td>
                  <td>{trip.reservationCode ? <Link className="ghost-button" href={agendaHref(trip)}>Ver reserva</Link> : <div className="inline-actions vesp-acciones-dia">{!["PENDING", "CONFIRMED"].includes(trip.status) ? null : naves.length
                    ? <ServiceCrewButton kind="ESPECIAL" id={trip.id} className="ghost-button modulo-asignar" title={trip.client} trigger={textoDeAsignar(!sinChofer)} />
                    : <NavesPendientes id={trip.id} version={trip.updatedAt.toISOString()} client={trip.client}
                        start={trip.serviceDate.toISOString().slice(0, 10)} end={(trip.endDate ?? trip.serviceDate).toISOString().slice(0, 10)}
                        label={textoDeAsignar(false)} tone="atencion" boton vehicles={vehiculos} drivers={choferes.map((chofer) => ({ id: chofer.id, name: chofer.name?.trim() || chofer.email, ...papelesDeChofer(chofer) }))} />}
                    {trip.status !== "CANCELLED" && <TripCancellation tripId={trip.id} version={trip.updatedAt.toISOString()} client={trip.client} className="ghost-button modulo-asignar" />}
                  </div>}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>
        )}
      </section>
    </AdminShell>
  );
}
