import { dateOnly } from "@/lib/special-trips/data";
import { ServiceCrewModal } from "@/components/asignar-flota/service-crew-modal";
import { cargarOcupacionDelDia } from "@/lib/fleet/cargar-ocupacion";
import { CurrencyField } from "@/components/currency-field";
import { formatPrice } from "@/app/reservas/[code]/presentation";
import { isAdminRole } from "@/lib/auth/roles";
import { releaseChapelcoVehicle, updateChapelcoFareAction } from "./actions";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { CHAPELCO_BOOKING_MODE } from "@/lib/chapelco/constants";
import { getChapelcoAvailability } from "@/lib/chapelco/repository";
import { ultimasMarcas } from "@/lib/driver/marcas";
import { registroAnteriorChapelco } from "@/lib/chapelco/registro-manifiesto";
import { OperationBoard } from "./operation-board";

type ChapelcoAdminPageProps = {
  searchParams?: Promise<{
    date?: string;
    notice?: string;
  }>;
};

function todayInputValue() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Salta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function serviceDateFromKey(dateKey: string) {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

export default async function ChapelcoAdminPage({ searchParams }: ChapelcoAdminPageProps) {
  const user = await getCurrentReservationsUserOrRedirect();
  const params = await searchParams;
  const serviceDate = params?.date && dateOnly(params.date) ? params.date : todayInputValue();
  const route = await prisma.travelRoute.findFirst({
    where: {
      bookingMode: CHAPELCO_BOOKING_MODE,
      specialType: "CHAPELCO"
    }
  });

  if (!route) {
    return (
      <AdminShell title="Chapelco" notice="Primero crea la ruta especial Chapelco." role={user.role}>
        <p className="muted">No encontramos una ruta con bookingMode CHAPELCO.</p>
      </AdminShell>
    );
  }

  const [vehicles, reservations, availability, duties, marcas, choferes, occupations] = await Promise.all([
    prisma.vehicle.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { seats: true }
        }
      }
    }),
    prisma.reservation.findMany({
      where: {
        routeId: route.id,
        bookingMode: CHAPELCO_BOOKING_MODE,
        status: {
          in: ["PENDING_PAYMENT", "CONFIRMED"]
        },
        chapelcoDetails: {
          serviceDate: serviceDateFromKey(serviceDate)
        }
      },
      include: {
        passenger: {
          select: {
            firstName: true,
            lastName: true,
            phone: true
          }
        },
        payment: {
          select: {
            status: true
          }
        },
        chapelcoStops: {
          where: { run: { operationDay: { serviceDate: serviceDateFromKey(serviceDate), routeId: route.id } } },
          orderBy: { createdAt: "asc" },
          select: { id: true, status: true, passengerCount: true, runId: true, run: { select: { direction: true, sequence: true } } }
        },
        chapelcoDetails: {
          select: {
            ascentSlot: true,
            pickupName: true,
            pickupAddress: true
          }
        }
      },
      orderBy: { createdAt: "asc" }
    }),
    getChapelcoAvailability(route.id, serviceDate),
    prisma.chapelcoVehicleDuty.findMany({
      where: { status: "ACTIVE", operationDay: { routeId: route.id, serviceDate: serviceDateFromKey(serviceDate) } },
      include: { vehicle: { select: { name: true } }, driver: { select: { name: true, email: true } } }
    }),
    prisma.driverServiceMark.findMany({ where: { fecha: serviceDate, servicioId: { startsWith: "vuelta-" }, tipo: "embarque" } }),
    prisma.user.findMany({ where: { role: "DRIVER", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }),
    cargarOcupacionDelDia(serviceDate)
  ]);

  const porFila = new Map<string, typeof marcas>();
  for (const marca of ultimasMarcas(marcas)) {
    const key = JSON.stringify([marca.servicioId, marca.filaId]);
    const registros = porFila.get(key) ?? [];
    registros.push(marca);
    porFila.set(key, registros);
  }
  const manifiesto = reservations.map(r => ({ ...r, registros: r.chapelcoStops.flatMap(p => {
    const vuelta = (p.run.direction === "UP" ? "Ascenso " : "Descenso ") + p.run.sequence;
    const anotaciones = porFila.get(JSON.stringify(["vuelta-" + p.runId, p.id])) ?? [];
    const anterior = registroAnteriorChapelco(p.status, p.passengerCount);
    const lineas = anotaciones.map(m => [m.nave || "Sin nave registrada", m.cantidad === 0 ? "Ausente" : m.cantidad + " de " + m.prevista + " embarcados",
      m.estado === "revision" ? "Para revisar" : null].filter(Boolean).join(" · "));
    if (anterior && !anotaciones.some(m => m.estado === "guardada")) lineas.unshift(anterior);
    if (!lineas.length) lineas.push("Sin informar");
    return lineas.map(linea => vuelta + " · " + linea);
  }) }));

  return (
    <AdminShell title="Chapelco" notice={params?.notice} role={user.role}>
      {isAdminRole(user.role) && <details className="plain-card admin-section">
        <summary>Tarifa por persona · {formatPrice(route.priceCents, route.currency)}</summary>
        <form className="admin-form-grid" action={updateChapelcoFareAction.bind(null, route.id, route.updatedAt.toISOString(), serviceDate)}>
          <label>Precio por persona<input name="price" inputMode="decimal" defaultValue={(route.priceCents / 100).toFixed(2)} required /></label>
          <CurrencyField label="Moneda de la tarifa" name="currency" defaultValue={route.currency} />
          <button type="submit" className="button">Guardar tarifa</button>
        </form>
      </details>}
      <section className="plain-card admin-section">
        <h2>Asignaciones de naves · {serviceDate}</h2>
        <ServiceCrewModal movement={{ area: "CHAPELCO", title: "Jornada de Chapelco", firstDay: serviceDate, lastDay: serviceDate, start: null, end: null }}
          returnTo={`/admin/chapelco?date=${serviceDate}`}
          assignment={{ serviceId: route.id, units: duties.map(d => ({ id: d.id, vehicle: { id: d.vehicleId, label: d.vehicle.name },
            driver: d.driverId && d.driver ? { id: d.driverId, label: d.driver.name || d.driver.email } : null })) }}
          options={{ occupations, canEditRoutes: false, firstDay: serviceDate, lastDay: serviceDate,
            drivers: choferes.map(d => ({ id: d.id, label: d.name || d.email, email: d.email })),
            vehicles: vehicles.filter(v => v._count.seats > 0 && v._count.seats <= 80).map(v => ({ id: v.id, name: v.name, internalNumber: v.internalNumber, licensePlate: v.licensePlate, seats: v._count.seats })) }} />
        {duties.map((duty) => <form key={duty.id} className="inline-actions" action={releaseChapelcoVehicle}>
          <input type="hidden" name="id" value={duty.id} />
          <span>{duty.vehicle.name} · {duty.driver?.name || duty.driver?.email || "Sin chofer"}</span>
          <button className="ghost-button" type="submit">Quitar</button>
        </form>)}
      </section>
      <OperationBoard
        routeId={route.id}
        serviceStartDate={route.serviceStartDate}
        serviceEndDate={route.serviceEndDate}
        serviceDate={serviceDate}
        vehicles={vehicles}
        reservations={manifiesto}
        availability={availability}
      />
    </AdminShell>
  );
}
