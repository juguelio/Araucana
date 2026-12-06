import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import { listAdminRoutes, listAdminSchedules } from "@/lib/booking/repository";
import { mismoLugar } from "@/lib/booking/place-names";
import { AirportSwapGuard } from "../../aeropuerto/reservar/airport-swap-guard";
import { AeropuertoAlta } from "../../aeropuerto/reservar/aeropuerto-alta";
import { NuevaReservaForm } from "./nueva-reserva-form";
import { CreatorSearch } from "./creator-search";
import { airport, airportDirection, creatorHref, farePlace, pickupPlace, readCreatorPlace, routePlace, sanMartin, serviceKey, sma } from "./creator-places";
import { OtherServiceForm } from "./other-service-form";
import { destinosDesde, origenes, serviciosDeRutas, unificarLugares, type Lugar } from "./viaje-utils";

const dayFormatter = new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "2-digit", month: "short", timeZone: "America/Argentina/Salta" });
const timeFormatter = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Salta" });

function unionPlaces(first: Lugar[], more: Lugar[]) {
  const places = new Map(first.map(place => [place.nombre, place]));
  for (const place of more) if (!places.has(place.nombre)) places.set(place.nombre, place);
  return [...places.values()];
}

export default async function NewReservationPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentReservationsUserOrRedirect();
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string") params[key] = value;
  const [rawRoutes, rawSchedules] = await Promise.all([listAdminRoutes(), listAdminSchedules({ bookableOnly: true, excludeAirport: true })]);
  const rutasCrudas = rawRoutes
    .filter((ruta) => ruta.isActive && ruta.bookingMode !== "AIRPORT" && ruta.bookingMode !== "CHAPELCO")
    .map((ruta) => ({ id: ruta.id, from: ruta.from, to: ruta.to, bookingMode: ruta.bookingMode, currency: ruta.currency, stops: ruta.stops }));
  // `excludeAirport`: el aeropuerto se reserva por vuelo, no por salida horaria (issue #79).
  const salidasCrudas = rawSchedules
    .filter((schedule) => schedule.availableSeats > 0)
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
  const allPlaces = unionPlaces(origins, rutas.map(r => ({ nombre: r.to, salidas: 0 })));
  if (!allPlaces.some(p => mismoLugar(p.nombre, sma))) allPlaces.unshift({ nombre: sma, salidas: 0 });
  const explicit = serviceKey(params.servicio);
  let from = readCreatorPlace(params.origenLugar);
  let to = readCreatorPlace(params.destinoLugar);
  // Los accesos antiguos pueden traer el recorrido por nombre o sólo su slug.
  if (!params.origenLugar && params.desde) from = routePlace(params.desde);
  if (!params.destinoLugar && params.hacia) to = routePlace(params.hacia);
  if (!from && !to && params.servicio && !explicit) {
    const legacy = serviciosDeRutas(salidas, rutas).find(r => r.clave === params.servicio);
    if (legacy) { from = routePlace(legacy.origen); to = routePlace(legacy.destino); }
  }
  if (!from && !to && explicit === "aeropuerto") {
    const arrival = params.sentido === "ARRIVAL";
    from = arrival ? airport : sanMartin;
    to = arrival ? sanMartin : airport;
  }
  const origin = farePlace(from, origins);
  const allowed = origin ? destinosDesde(salidas, origin, rutas) : [];
  const destination = farePlace(to, allowed);
  // En «Hacia» la cantidad corresponde al tramo desde el origen seleccionado.
  const destinations = explicit === "regular" && origin ? allowed
    : unionPlaces(allowed, allPlaces.map(place => ({ ...place, salidas: 0 })));
  const direction = airportDirection(from, to);
  const service = explicit ?? (direction ? "aeropuerto" : origin && destination ? "regular" : undefined);
  const query = new URLSearchParams(params);
  query.delete("date");
  const regularDate = z.iso.date().safeParse(params.date).data ?? z.iso.date().safeParse(params.fecha).data;
  const formKey = JSON.stringify([from, to, service, service === "regular" ? regularDate : null]);
  const endpoints = { from, to };
  const pickup = direction === "ARRIVAL" ? to : from;

  return (
    <AdminShell title="Crear reserva" eyebrow="Reservas" notice={params.notice ?? params.aviso} role={user.role}>
      <section className="admin-section alta-pagina">
        <AirportSwapGuard>
          <CreatorSearch {...endpoints} service={service} explicit={explicit} origins={allPlaces}
            destinations={destinations} />
          {service === "aeropuerto" && direction &&
            <AeropuertoAlta unified agencia={params.agencia} initialPlace={pickupPlace(pickup)} creatorHref={creatorHref(query, endpoints, "aeropuerto")}
              date={params.date} tramos={params.tramos} sentido={direction} vuelo={params.vuelo}
              sentidoPorDefecto={direction} abrir={params.abrir} />}
          {service === "aeropuerto" && !direction && <p role="status">Elegí Aeropuerto Chapelco como origen o destino para ver los vuelos.</p>}
          {service === "regular" && origin && destination &&
            <NuevaReservaForm key={formKey} submissionKey={randomUUID()} initialDate={regularDate} unified confirmSmaTerminal={mismoLugar(origin, sma) && mismoLugar(destination, "Villa Traful")}
              schedules={salidas} rutas={rutas} inicio={{ origen: origin, destino: destination }} agencia={params.agencia?.slice(0, 120)} />}
          {service === "regular" && (!origin || !destination) && <p role="status">{from && to
            ? "No hay un recorrido regular que cubra este tramo. Podés elegir otro servicio."
            : "Elegí el origen y el destino para ver las salidas regulares."}</p>}
          {(service === "especial" || service === "excursion" || service === "concesion") &&
            <OtherServiceForm key={formKey} service={service} {...endpoints} params={params} />}
          {!service && from && to && <p role="status">No hay un servicio regular para este recorrido. Usá «Elegir servicio» para continuar.</p>}
        </AirportSwapGuard>
      </section>
    </AdminShell>
  );
}
