import Link from "next/link";
import { AirportAddressMap } from "@/components/airport-address-map";
import { ServiceCrewButton } from "@/components/asignar-flota/service-crew-button";
import { formatDateTime, formatPrice } from "@/app/reservas/[code]/presentation";
import { ParadasDeLaReserva } from "@/app/reservas/[code]/paradas-de-la-reserva";
import { flightLocalTime, privateLegLabel } from "@/lib/airport/private-itinerary";
import { horaEfectivaDelVuelo } from "@/lib/airport/effective-time";
import { isPaihuenReservation, paihuenPickupTime } from "@/lib/airport/paihuen";
import { airportPickupStart } from "@/lib/airport/pickup-start";
import { getAirportServiceOrderBlocks } from "@/lib/airport/service-order-data";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import type { ReservationDetailDto } from "@/lib/booking/types";
import { prisma } from "@/lib/db/prisma";
import { PrivateTransferEdit } from "../../aeropuerto/reservar/private-edit";
import { RowModal } from "../row-modal";
import { Dato } from "./ficha-layout";

const tripulacion = { vehicle: { select: { name: true } }, driver: { select: { name: true, email: true } } };
function unidad({ vehicle, driver }: { vehicle: { name: string } | null; driver: { name: string | null; email: string } | null }) {
  return [vehicle?.name, driver?.name || driver?.email].filter(Boolean).join(" · ");
}

async function flotaDeReserva(reserva: ReservationDetailDto) {
  if (reserva.status === "CANCELLED") return [];
  const airport = reserva.airportDetails;
  if (airport?.flightId) {
    if (!airport.isPrivate) {
      const { blocks } = await getAirportServiceOrderBlocks(argentinaDateKey(airport.serviceDate), airport.flightId, { incluirVacias: false });
      return blocks.flatMap(({ vehicle, passengers }) =>
        vehicle && passengers.some(pasajero => pasajero.reservationId === reserva.id)
          ? [[vehicle.name, vehicle.driver].filter(Boolean).join(" · ")] : []);
    }
    const asignaciones = await prisma.airportVehicleAssignment.findMany({
      where: { privateReservationId: reserva.id },
      select: tripulacion, orderBy: { createdAt: "asc" }
    });
    return asignaciones.map(unidad);
  }
  if (reserva.chapelcoDetails) {
    const paradas = await prisma.chapelcoManifestStop.findMany({
      where: { reservationId: reserva.id, run: { status: { not: "CANCELLED" } } },
      select: { run: { select: { direction: true, vehicleDuty: { select: tripulacion } } } }, orderBy: { createdAt: "asc" }
    });
    return paradas.map(({ run }) => `${run.direction === "UP" ? "Subida" : "Bajada"} · ${unidad(run.vehicleDuty)}`);
  }
  if (reserva.schedule.id && !airport) {
    const salida = await prisma.schedule.findUnique({ where: { id: reserva.schedule.id },
      select: { ...tripulacion, extraUnits: { select: tripulacion, orderBy: { createdAt: "asc" } } } });
    if (salida) return [salida, ...salida.extraUnits].map(unidad).filter(Boolean);
  }
  return [];
}

export async function Viaje({ reserva, editar, contexto }: { reserva: ReservationDetailDto; editar: boolean; contexto: string }) {
  const airport = reserva.airportDetails;
  const cerro = reserva.chapelcoDetails;
  const punto = airport ?? cerro;
  const vuelo = airport?.flight;
  const privado = airport?.isPrivate;
  const activo = reserva.status !== "CANCELLED";
  const otro = reserva.roundTripPartner;
  const start = privado && vuelo ? flightLocalTime(vuelo) : undefined;
  const partner = privado && otro?.airport?.flight ? flightLocalTime(otro.airport.flight) : undefined;
  const unidades = await flotaDeReserva(reserva);
  const inicio = vuelo && airport && activo ? paihuenPickupTime(airportPickupStart({ ...vuelo, direction: airport.direction }),
    airport.direction === "DEPARTURE" && isPaihuenReservation(airport)) : null;
  const fechaCerro = cerro && new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "UTC" }).format(cerro.serviceDate);
  const direccion = airport?.direction === "ARRIVAL" ? "Dirección de destino" : "Dirección de búsqueda";
  const coordenadas = punto?.pickupLatitude != null && punto.pickupLongitude != null
    ? [punto.pickupLatitude, punto.pickupLongitude] as const : null;
  return <>
    <dl className="ficha-datos">
      <Dato titulo="Ruta">{airport || cerro ? `${reserva.route.from} → ${reserva.route.to}` : <ParadasDeLaReserva reservation={reserva} />}</Dato>
      {privado && airport.referenceName && <Dato titulo="Nombre de referencia">{airport.referenceName}</Dato>}
      {airport && <Dato titulo="Vuelo">{airport.flightNumber} · {airport.direction === "ARRIVAL" ? "Llegada a CPC" : "Salida de CPC"}</Dato>}
      <Dato titulo={airport ? (vuelo?.estimatedAt ? "Horario estimado del vuelo" : "Horario del vuelo") : cerro ? "Fecha y franja" : "Salida"}>
        {cerro ? `${fechaCerro} · ${cerro.ascentSlot}` : formatDateTime(vuelo ? horaEfectivaDelVuelo(vuelo) : airport?.serviceDate ?? reserva.schedule.departureAt)}
      </Dato>
      {inicio && <Dato titulo={vuelo?.pickupStartOverrideAt ? "Inicio de recorrida" : "Inicio estimado de recorrida"}>{formatDateTime(inicio)}</Dato>}
      {unidades.length > 0 && <Dato titulo="Nave y chofer">{unidades.map((texto, i) => <div key={`${i}-${texto}`}>{texto}</div>)}</Dato>}
    </dl>
    {otro && <Link className="table-link" href={`/admin/reservas/${otro.code}${contexto}`}>Ida y vuelta · ver {otro.direction === "ARRIVAL" ? "la llegada" : otro.direction === "DEPARTURE" ? "la vuelta" : "el otro tramo"} →</Link>}
    {privado && airport.privateStops?.length ? <div className="ficha-subseccion">
      <h3>Paradas del traslado privado</h3>
      <ol className="ficha-paradas">{airport.privateStops.map((parada, i) =>
        <li key={i}>{parada.destination} · {parada.passengers} {parada.passengers === 1 ? "pasajero" : "pasajeros"}
          {parada.point && <details><summary>Ver mapa de la parada {i + 1}</summary>
            <AirportAddressMap address={parada.destination} point={parada.point} /></details>}
        </li>)}</ol>
      {airport.privateItinerary?.length ? <>
        <h3>Tramos del viaje privado</h3>
        <ol className="ficha-paradas">{airport.privateItinerary.map((leg, i) => <li key={i}>{privateLegLabel(leg)}</li>)}</ol>
      </> : null}
      {activo && <RowModal trigger="Editar pasajeros y paradas" triggerLabel="Editar pasajeros y paradas" triggerClassName="ghost-button"
        eyebrow={reserva.shortCode} title="Pasajeros y paradas del traslado privado">
        <PrivateTransferEdit code={reserva.code} direction={airport.direction === "DEPARTURE" ? "DEPARTURE" : "ARRIVAL"} initialStops={airport.privateStops}
          initialItinerary={airport.privateItinerary} start={start && (!partner || partner > start) ? start : undefined} end={partner} />
      </RowModal>}
      {activo && airport.flightId && <ServiceCrewButton kind="AEROPUERTO" id={airport.flightId} privateId={reserva.id} title={`Traslado privado · ${reserva.shortCode}`} />}
      {activo && vuelo && <Link className="table-link" href={`/admin/aeropuerto?date=${argentinaDateKey(vuelo.scheduledAt)}#vuelo-${airport.flightId}`}>Administrar naves y choferes</Link>}
    </div> : punto && (!editar || !activo || privado) ? <div className="ficha-subseccion">
      <h3>{direccion}</h3>
      {punto.pickupName && <strong>{punto.pickupName}</strong>}
      <p>{punto.pickupAddress || (coordenadas ? "Ubicación marcada en el mapa" : "Sin cargar")}</p>
      {punto.pickupNotes && <p>Notas del traslado · {punto.pickupNotes}</p>}
      {(coordenadas || punto.pickupAddress) && <details><summary>Ver mapa</summary>
        <AirportAddressMap address={punto.pickupAddress ?? ""} point={coordenadas ? [...coordenadas] : null} />
      </details>}
    </div> : null}
  </>;
}

export function Ocupacion({ reserva }: { reserva: ReservationDetailDto }) {
  const airport = reserva.airportDetails;
  return <dl className="ficha-datos">
    <Dato titulo="Lugares que ocupa">{reserva.passengerCount}</Dato>
    <Dato titulo="Media tarifa (4 a 8 años)">{reserva.halfFareCount ?? 0}</Dato>
    <Dato titulo="Sin cargo (menores de 4)">{reserva.freeFareCount ?? 0}</Dato>
    {airport && <Dato titulo="Equipaje deportivo">{airport.sportsLuggageCount ?? 0} {airport.sportsLuggageCount === 1 ? "bulto" : "bultos"}</Dato>}
  </dl>;
}

export function AdicionalesYBoletos({ reserva }: { reserva: ReservationDetailDto }) {
  const a = reserva.airportDetails;
  const acompanantes = reserva.passengers?.slice(1) ?? [];
  const tickets = reserva.serviceTickets ?? (reserva.serviceTicket ? [reserva.serviceTicket] : []);
  const montos = [
    ["Equipaje deportivo", (a?.sportsLuggageCount ?? 0) * (a?.sportsLuggageUnitCents ?? 0)],
    ["Adicional Paihuén", (a?.paihuenUnitCents ?? 0) * reserva.passengerCount],
    ["Tarifa Paihuén por persona", a?.paihuenFareCents ?? 0], ["Recargo por zona", a?.zoneExtraCents ?? 0]
  ] as const;
  return <>
    {(reserva.seatNumber || montos.some(([, monto]) => monto > 0)) && <dl className="ficha-datos">
      {reserva.seatNumber && <Dato titulo="Asiento">{reserva.seatNumber}</Dato>}
      {montos.filter(([, monto]) => monto > 0).map(([label, monto]) => <Dato key={label} titulo={label}>{formatPrice(monto, reserva.currency)}</Dato>)}
    </dl>}
    {acompanantes.length > 0 && <div className="ficha-subseccion"><h3>Acompañantes</h3>
      <ul className="ficha-lista">{acompanantes.map((persona, i) =>
        <li key={i}>{persona.firstName} {persona.lastName}{persona.documentId && ` · ${persona.documentType} ${persona.documentId}`}</li>)}</ul>
    </div>}
    {tickets.length > 0 && <ul className="ficha-lista">{tickets.map(boleto => <li key={boleto.displayNumber}>
      <Link className="table-link" href={`/reservas/${reserva.code}/boleto`}>Boleto N° {boleto.displayNumber}</Link>
      {reserva.passengers?.[boleto.passengerIndex] && ` · ${reserva.passengers[boleto.passengerIndex].firstName} ${reserva.passengers[boleto.passengerIndex].lastName}`}
      {boleto.status === "ANULADO" && " · anulado"}
    </li>)}</ul>}
  </>;
}
