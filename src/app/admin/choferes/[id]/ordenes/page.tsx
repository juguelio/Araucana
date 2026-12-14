import { legRoute, pendingDeparture } from "@/lib/special-trips/itinerary";
import { TemporalField } from "@/components/temporal/temporal-field";
import { AvisoLlegadaOrden } from "@/components/aviso-llegada-orden";
import { MarcasDelServicio } from "@/components/marcas-del-servicio";
import { cargarJornadaApp } from "@/lib/driver/jornada-app";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { RouteSheetDocument } from "@/components/route-sheet";
import { AirportServiceOrders, airportPrintDocument, CabeceraOrden } from "@/components/service-order-sheet";
import { fechaDeLaOrden, horaEnSalta } from "@/lib/airport/service-order";
import { getCurrentDriverManagerOrRedirect } from "@/lib/auth/admin";
import { prisma } from "@/lib/db/prisma";
import { listDriverServiceOrders } from "@/lib/driver/service-orders";
import { localDateKey } from "@/lib/operations/day-board";
import { argentina, dateOnly, legSchema, localDateTime, pointsForLeg, tripContactLabel } from "@/lib/special-trips/data";
import { ServicePrintSelection, type ServicePrintDocument } from "@/components/service-print-selection";
import "./ordenes.css";

export const metadata = {
  title: "Órdenes de servicio por chofer · La Araucana",
  robots: { index: false, follow: false }
};

type SpecialOrder = Extract<Awaited<ReturnType<typeof listDriverServiceOrders>>[number], { type: "special" }>;

const formatDateTime = (date: Date, timeZone = argentina) => new Intl.DateTimeFormat("es-AR", {
  dateStyle: "short", timeStyle: "short", timeZone
}).format(date);

function horarioDelTramo(value: string, zone: string) {
  const time = localDateTime(value, zone);
  return time ? formatDateTime(time, zone) : value;
}

function SpecialOrderSheet({ order, driver, date }: { order: SpecialOrder; driver: string; date: string }) {
  const { assignment: { trip, vehicle, startsAt, endsAt } } = order;
  const legs = Array.isArray(trip.legs) ? trip.legs.flatMap((value) => {
    const leg = legSchema.safeParse(value);
    return leg.success ? [leg.data] : [];
  }) : [];
  const contact = tripContactLabel(trip);
  return (
    <article className="orden">
      <CabeceraOrden fecha={fechaDeLaOrden(date)} antetitulo="Orden de servicio" titulo="Viaje especial" />
      <h2 className="orden-bloque-titulo">{trip.client}</h2>
      <dl className="orden-especial-datos">
        <div><dt>Chofer</dt><dd>{driver}</dd></div>
        <div><dt>Nave</dt><dd>{vehicle.name}</dd></div>
        <div><dt>Inicio de la asignación</dt><dd>{formatDateTime(startsAt)}</dd></div>
        <div><dt>Fin de la asignación</dt><dd>{formatDateTime(endsAt)}</dd></div>
        <div><dt>Pasajeros del viaje</dt><dd>{trip.passengers ?? "Sin cargar"}</dd></div>
        <div><dt>Contacto</dt><dd>{contact || "Sin cargar"}<AvisoLlegadaOrden telefono={trip.contactPhone ?? trip.contact} /></dd></div>
      </dl>
      <h3>Itinerario</h3>
      {legs.length ? (
        <ol className="orden-especial-tramos">
          {legs.map((leg, index) => {
            const points = pointsForLeg(leg);
            return (
              <li key={index}>
                <strong>{legRoute(leg) || `Tramo ${index + 1}`}</strong>
                {leg.departure ? <div>Salida · {horarioDelTramo(leg.departure, leg.zone)}</div> : leg.departureDate && <div>{pendingDeparture(leg)}</div>}
                {leg.arrival ? <div>{leg.legKind === "outing" ? "Regreso" : "Llegada"} · {horarioDelTramo(leg.arrival, leg.arrivalZone ?? leg.zone)}</div> : null}
                {points.length ? (
                  <ul aria-label="Puntos intermedios">
                    {points.map((point, i) => <li key={i}>{point.name}{point.date ? ` · ${point.date.split("-").reverse().join("/")}` : null}</li>)}
                  </ul>
                ) : null}
                {leg.description ? <p className="orden-especial-notas">{leg.description}</p> : null}
              </li>
            );
          })}
        </ol>
      ) : <p className="orden-especial-notas">{trip.destinationSearch.trim() || "Sin itinerario cargado."}</p>}
      {trip.notes ? <p className="orden-especial-notas"><strong>Notas</strong> · {trip.notes}</p> : null}
    </article>
  );
}

export default async function DriverOrdersPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fecha?: string | string[] }>;
}) {
  const actor = await getCurrentDriverManagerOrRedirect();
  const [{ id }, { fecha }] = await Promise.all([params, searchParams]);
  const date = typeof fecha === "string" && dateOnly(fecha) ? fecha : localDateKey(new Date());
  const driver = await prisma.user.findFirst({
    where: { id, role: "DRIVER" },
    select: { id: true, name: true, email: true }
  });
  if (!driver) notFound();

  const driverName = driver.name?.trim() || driver.email;
  const driverHref = `/admin/choferes/${driver.id}`;
  const [orders, jornada] = await Promise.all([listDriverServiceOrders(driver.id, date), cargarJornadaApp(driver.id, date, 1)]);
  const marcas = await prisma.driverServiceMark.findMany({
    where: { fecha: date, OR: [{ driverId: driver.id }, { servicioId: { in: jornada.servicios.map(s => s.id) } }] }
  });
  const asignadas = new Set(jornada.servicios.map(s => s.id));
  const anteriores = [...new Set(marcas.filter(m => !asignadas.has(m.servicioId)).map(m => m.servicioId))];

  const airportOrders = orders.filter(order => order.type === "airport");
  const documents = orders.map<ServicePrintDocument>((order) => {
    const id = `${order.type}-${order.id}`;
    const time = horaEnSalta(order.at);
    switch (order.type) {
      case "airport":
        return { ...airportPrintDocument(date, order.block, order.oficina), id };
      case "special":
        return {
          id, title: order.assignment.trip.client,
          detail: `Viaje especial · ${time} · ${order.assignment.vehicle.name}`,
          content: <SpecialOrderSheet order={order} driver={driverName} date={date} />
        };
      case "route":
        return {
          id, title: order.sheet.routeShortLabel,
          table: "route",
          detail: `Servicio público · ${time} · ${order.vehicles.join(" + ") || "Nave pendiente"}`,
          content: <RouteSheetDocument sheet={order.sheet} assignment={order.vehicles.length ? `Nave asignada: ${order.vehicles.join(" + ")}` : "Nave pendiente"} />
        };
    }
  });

  for (const servicio of jornada.servicios.filter(s => s.tipo === "Concesiones" || s.tipo === "Chapelco")) {
    documents.push({
      id: JSON.stringify([servicio.id, servicio.nave?.id]), title: servicio.titulo,
      detail: [servicio.tipo, servicio.nave?.nombre ?? "Nave pendiente"].join(" · "),
      content: <article className="orden"><CabeceraOrden fecha={fechaDeLaOrden(date)} antetitulo="Orden de servicio" titulo={servicio.tipo} />
        <h2>{servicio.titulo}</h2><p>{[servicio.nave?.nombre, ...servicio.indicaciones].filter(Boolean).join(" · ")}</p>
        {servicio.salida && <p>Salida · {horaEnSalta(new Date(servicio.salida))}</p>}
        {servicio.paradas.length > 0 && <ol>{servicio.paradas.map((p, i) => <li key={i}>{p}</li>)}</ol>}
        {servicio.filas.length > 0 && <ul>{servicio.filas.map(f => <li key={f.id}>{f.nombre} · {f.cantidad} · {f.detalle}<AvisoLlegadaOrden telefono={f.telefono} /></li>)}</ul>}
      </article>
    });
  }

  return (
    <AdminShell title="Hoja del chofer" eyebrow={driverName} role={actor.role}
      action={<div className="inline-actions">
        <Link className="ghost-button" href={`/admin/choferes?dia=${date}`}>Volver a choferes</Link>
        <Link className="ghost-button" href={`${driverHref}/actividad?dia=${date}`}>Volver a la ficha</Link>
      </div>}>
      <div className="driver-orders">
        <div className="driver-orders-controls inline-actions no-print">
          <form action={`${driverHref}/ordenes`} className="inline-actions">
            <TemporalField label="Fecha del servicio" kind="date" name="fecha" defaultValue={date} required />
            <button className="ghost-button" type="submit">Ver órdenes</button>
          </form>
        </div>
        {airportOrders.length > 0 && airportOrders.length === documents.length ? (
          <AirportServiceOrders date={date} blocks={airportOrders.map(order => order.block)} oficina={airportOrders[0].oficina} variante="chofer" />
        ) : documents.length ? (
          <ServicePrintSelection key={JSON.stringify([driver.id, date, documents.map(({ id }) => id)])} documents={documents} preview />
        ) : <p className="plain-card admin-section">No hay servicios asignados a este chofer en la fecha elegida.</p>}
        <div className="no-print">{[...asignadas, ...anteriores].map(id => {
          const registros = marcas.filter(m => m.servicioId === id);
          const servicio = jornada.servicios.find(s => s.id === id);
          const titulo = servicio?.titulo ?? registros[0]?.servicio;
          return <details key={id}><summary>{titulo} · Registro del chofer</summary><MarcasDelServicio marcas={registros} filas={servicio?.filas} /></details>;
        })}</div>
      </div>
    </AdminShell>
  );
}
