import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { BookingRoutePanel } from "@/components/booking-route-panel";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { listAdminRoutes, listAdminSchedules } from "@/lib/booking/repository";
import { mismoLugar } from "@/lib/booking/place-names";
import { AirportSwapGuard } from "../../aeropuerto/reservar/airport-swap-guard";
import { AeropuertoAlta } from "../../aeropuerto/reservar/aeropuerto-alta";
import { NuevaReservaForm } from "./nueva-reserva-form";
import { CreatorSearch } from "./creator-search";
import { airport, airportDirection, airportEndpoints, airportGroundBases, baseChoices, creatorHref, farePlace, readCreatorPlace, readPrivateStop, serviceKey, sma, specialAirportRoute } from "./creator-places";
import { OtherServiceForm } from "./other-service-form";
import { destinosDesde, origenes, serviciosDeRutas, unificarLugares } from "./viaje-utils";

const dayFormatter = new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "2-digit", month: "short", timeZone: "America/Argentina/Salta" });
const timeFormatter = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Salta" });

export default async function NewReservationPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentReservationsUserOrRedirect();
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params[key] = value;
  if (params.servicio === "concesion") {
    const query = new URLSearchParams();
    const fecha = params.fecha ?? params.date;
    if (fecha) query.set("fecha", fecha);
    if (params.tipo) query.set("tipo", params.tipo);
    const aviso = params.aviso ?? params.notice;
    if (aviso) query.set("aviso", aviso);
    redirect("/admin/escolares/nuevo" + (query.size ? "?" + query : ""));
  }
  const [rawRoutes, rawSchedules] = await Promise.all([listAdminRoutes(), listAdminSchedules({ bookableOnly: true, excludeAirport: true })]);
  const rutasCrudas = rawRoutes
    .filter((ruta) => ruta.isActive && ruta.bookingMode !== "AIRPORT" && ruta.bookingMode !== "CHAPELCO")
    .map((ruta) => ({ id: ruta.id, from: ruta.from, to: ruta.to, bookingMode: ruta.bookingMode, currency: ruta.currency, stops: ruta.stops }));
  // `excludeAirport`: el aeropuerto se reserva por vuelo, no por salida horaria (issue #79).
  const salidasCrudas = rawSchedules
    .filter((schedule) => schedule.availableSeats > 0 && schedule.bookingMode !== "CHAPELCO")
    .map((schedule) => ({
      id: schedule.id,
      from: schedule.from,
      to: schedule.to,
      dayKey: argentinaDateKey(schedule.departureAt),
      dayLabel: dayFormatter.format(schedule.departureAt),
      timeLabel: timeFormatter.format(schedule.departureAt),
      availableSeats: schedule.availableSeats,
      status: schedule.status,
      stopFares: schedule.stopFares,
      bookingMode: schedule.bookingMode,
      priceCents: schedule.priceCents,
      currency: schedule.currency
    }));
  const { salidas, rutas } = unificarLugares(salidasCrudas, rutasCrudas);

  const origins = origenes(salidas, rutas);
  const rawFrom = params.origenLugar ?? params.desde;
  const rawTo = params.destinoLugar ?? params.hacia;
  const defaultService = !rawFrom && !rawTo ? "aeropuerto" : undefined;
  const explicit = serviceKey(params.servicio || defaultService);
  const airportBase = [{ nombre: airport.name, salidas: 0 }];
  const routeBases = [origins, rutas.map(r => ({ nombre: r.to, salidas: 0 })), [{ nombre: sma, salidas: 0 }]];
  const allPlaces = explicit === "regular" ? baseChoices(...routeBases, airportBase) : baseChoices(airportBase, ...routeBases);
  let from = readCreatorPlace(rawFrom, allPlaces);
  let to = readCreatorPlace(rawTo, allPlaces);
  const airportBases = airportGroundBases(allPlaces);
  if (!explicit || explicit === "aeropuerto" || explicit === "especial") {
    from ??= readPrivateStop(rawFrom) ?? readCreatorPlace(rawFrom, airportBases);
    to ??= readPrivateStop(rawTo) ?? readCreatorPlace(rawTo, airportBases);
  }
  if (explicit === "especial" && (params.origenEspecial || params.destinoEspecial)) {
    const places = specialAirportRoute(params.origenEspecial ?? from?.name ?? "", params.destinoEspecial ?? to?.name ?? "");
    if (places) redirect(creatorHref(new URLSearchParams(params), places, "aeropuerto"));
  }
  if (explicit === "regular" && (from?.kind === "airport" || to?.kind === "airport")) {
    redirect(creatorHref(new URLSearchParams(params), { from, to }, explicit));
  }
  if (!from && !to && params.servicio && !explicit) {
    const legacy = serviciosDeRutas(salidas, rutas).find(r => r.clave === params.servicio);
    if (legacy) {
      from = readCreatorPlace(legacy.origen, allPlaces);
      to = readCreatorPlace(legacy.destino, allPlaces);
    }
  }
  if (explicit === "aeropuerto" && ((!from && !to) || (from && to))) {
    ({ from, to } = airportEndpoints(from, to, params.sentido));
  }
  const origin = farePlace(from, origins);
  const allowed = origin ? destinosDesde(salidas, origin, rutas) : [];
  const destination = farePlace(to, allowed);
  // En «Hacia» la cantidad corresponde al tramo desde el origen seleccionado.
  const filterByOrigin = from && from.kind !== "airport" && (!explicit || explicit === "regular");
  const otherDestinations = filterByOrigin ? [] : allPlaces.map(place => ({ ...place, salidas: 0 }));
  const destinations = explicit === "regular" ? baseChoices(allowed, otherDestinations, airportBase)
    : baseChoices(airportBase, allowed, otherDestinations);
  const direction = airportDirection(from, to);
  if ((!explicit || explicit === "regular") && from && to && !direction && !destination) {
    redirect(creatorHref(new URLSearchParams(params), { from, to }, "especial"));
  }
  const service = explicit ?? (direction ? "aeropuerto" : origin && destination ? "regular" : undefined);
  const query = new URLSearchParams(params);
  query.delete("date");
  const regularDate = z.iso.date().safeParse(params.date).data ?? z.iso.date().safeParse(params.fecha).data;
  // Desde Boletería se conserva el horario elegido sólo mientras la salida siga a la venta.
  const selected = service === "regular" && params.salida ? salidas.find(row =>
    row.id === params.salida && row.dayKey === regularDate && row.from === origin && row.to === destination
  ) : undefined;
  const formKey = JSON.stringify([from, to, service, service === "regular" ? regularDate : null, selected?.id]);
  const endpoints = { from, to };
  // Invertir el mismo par conserva la carga del privado. Otra base inicia un nuevo retiro.
  const transferBase = direction === "ARRIVAL" ? to : from;

  let booking = service === "especial" ? null : <BookingRoutePanel />;
  if (service === "aeropuerto" && direction) {
    booking = (
      <AeropuertoAlta key={transferBase?.name ?? sma} unified agencia={params.agencia} creatorHref={creatorHref(query, endpoints, "aeropuerto")}
        privateBase={transferBase && !mismoLugar(transferBase.name, sma) ? transferBase : undefined}
        date={params.date} tramos={params.tramos} sentido={direction} vuelo={params.vuelo}
        sentidoPorDefecto={direction} abrir={params.abrir} />
    );
  } else if (service === "regular" && origin && destination) {
    booking = (
      <NuevaReservaForm key={formKey} submissionKey={randomUUID()} initialDate={regularDate} initialDeparture={selected} unified confirmSmaTerminal={mismoLugar(origin, sma) && mismoLugar(destination, "Villa Traful")}
        schedules={salidas} rutas={rutas} inicio={{ origen: origin, destino: destination }} agencia={params.agencia?.slice(0, 120)} />
    );
  }

  return (
    <AdminShell title="RESERVAR" eyebrow="NUEVA RESERVA." notice={params.notice ?? params.aviso} role={user.role}>
      <section className="admin-section alta-pagina">
        <AirportSwapGuard>
          <CreatorSearch {...endpoints} service={service} explicit={explicit}
            origins={service === "aeropuerto" && to?.kind === "airport" ? airportBases : allPlaces}
            destinations={service === "aeropuerto" && from?.kind === "airport" ? airportBases : destinations}
            regularConnections={service === "especial" ? origins.map(origin => ({
              origin, destinations: baseChoices(destinosDesde(salidas, origin.nombre, rutas))
            })) : []}
            hasRegularRoute={Boolean(destination)}>
            {booking}
            {service === "aeropuerto" && !direction && <p role="status">Elegí Aeropuerto Chapelco como origen o destino para ver los vuelos.</p>}
            {service === "regular" && !destination && <p role="status">Elegí el origen y el destino para ver las salidas regulares.</p>}
            {(service === "especial" || service === "excursion") &&
              <OtherServiceForm key={formKey} service={service} {...endpoints} params={params} />}
          </CreatorSearch>
        </AirportSwapGuard>
      </section>
    </AdminShell>
  );
}
