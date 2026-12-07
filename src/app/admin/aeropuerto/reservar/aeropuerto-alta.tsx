import { BookingRoutePanel } from "@/components/booking-route-panel";
import { AirportTransferChoice } from "./private-checkout";
import { opcionesDeCombi } from "../combi-modal";
import { AirportCheckoutForm } from "@/app/reservar/[slug]/airport-checkout-form";
import { RoundTripCheckoutForm } from "@/app/reservar/[slug]/ida-y-vuelta/round-trip-checkout-form";
import { loadAirportCheckoutFlights } from "@/lib/airport/checkout-flights";
import { getAirportFares } from "@/lib/airport/fares";
import { getAirportExtras } from "@/lib/airport/extras-settings";
import { getAirportCoverage } from "@/lib/airport/pickup-zone-settings";
import { getAirportOfficePickup, officePickupReady } from "@/lib/airport/office-pickup";
import { argentinaDateKey } from "@/lib/booking/admin-filters";
import type { LugarDeOtroServicio } from "@/app/reservar/[slug]/ida-y-vuelta/trip-search-bar";
import type { CreatorPlace } from "../../reservas/nueva/creator-places";

/** Dónde vive el alta de aeropuerto: la pantalla única de «Reservar», con el aeropuerto elegido. */
export const ALTA_AEROPUERTO = "/admin/reservas/nueva?servicio=aeropuerto";

export type ParametrosAltaAeropuerto = { date?: string; tramos?: string; sentido?: string; vuelo?: string; abrir?: string };

/**
 * El alta de aeropuerto del panel (un tramo o ida y vuelta), sin la página alrededor: la usa la
 * pantalla única de «Reservar» (pedido de Jugue, 19-nov: «que todo se pueda hacer desde la misma
 * pantalla»). Es lo que antes era `/admin/aeropuerto/reservar`, que ahora redirige acá.
 */
export async function AeropuertoAlta({ date, tramos, sentido, vuelo, abrir, lugaresExtra, sentidoPorDefecto, agencia, privateBase, unified = false, creatorHref = ALTA_AEROPUERTO }: ParametrosAltaAeropuerto & {
  agencia?: string;
  privateBase?: CreatorPlace;
  unified?: boolean;
  creatorHref?: string;
  /** Sin sentido en el link: «Reservar» abre en San Martín → Aeropuerto (salida), sin bajar sola. */
  sentidoPorDefecto?: "ARRIVAL" | "DEPARTURE";
  /** Los lugares de las rutas por salida en Desde/Hacia (19-nov: todo desde la misma pantalla). */
  lugaresExtra?: { desde: LugarDeOtroServicio[]; hacia: LugarDeOtroServicio[] };
}) {
  // El vuelo ya elegido al pasar de un tramo a ida y vuelta (o al revés).
  const vueloElegido = typeof vuelo === "string" && /^[\w-]{1,64}$/.test(vuelo) ? vuelo : undefined;
  const sentidoPedido = sentido === "ARRIVAL" || sentido === "DEPARTURE" ? sentido : null;
  const idaYVuelta = tramos === "ida-y-vuelta";
  const today = argentinaDateKey(new Date());
  const initialDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today ? date : today;
  const fares = await getAirportFares();
  const route = fares.ARRIVAL ?? fares.DEPARTURE;
  const missingFare = unified && sentidoPedido && !fares[sentidoPedido] ? "No hay tarifa activa para este sentido del traslado."
    : unified && idaYVuelta && (!fares.ARRIVAL || !fares.DEPARTURE) ? "La ida y vuelta necesita una tarifa activa en ambos sentidos."
    : null;
  if (missingFare || !route) return <>
    {unified && <BookingRoutePanel />}
    <p className="muted">{missingFare ?? "No hay rutas de aeropuerto activas para reservar."}</p>
  </>;

  const [flights, coverage, extras, officePickup, fleet] = await Promise.all([
    loadAirportCheckoutFlights(initialDate), getAirportCoverage(), getAirportExtras(), getAirportOfficePickup(), opcionesDeCombi()
  ]);
  const preferredDirection = sentidoPedido ?? sentidoPorDefecto;
  const initialDirection = preferredDirection && fares[preferredDirection] ? preferredDirection : fares.ARRIVAL ? "ARRIVAL" : "DEPARTURE";

  const initialAgency = agencia?.trim().slice(0, 120);
  return (
    <AirportTransferChoice initialAgency={initialAgency} privateBase={privateBase} slug={route.slug} fares={fares} vehicles={fleet.naves} drivers={fleet.choferes}>
      {idaYVuelta ? (
        <RoundTripCheckoutForm
          key={unified ? initialDirection : undefined}
          unified={unified}
          initialAgency={initialAgency}
          fromAdmin
          // «Agregar vuelta» ya no pide un segundo toque: la vuelta entra con sus días abiertos.
          abrirLaVuelta={abrir === "vuelta"}
          lugaresExtra={lugaresExtra}
          singleHrefs={{
            ARRIVAL: `${creatorHref}&date=${initialDate}&sentido=ARRIVAL`,
            DEPARTURE: `${creatorHref}&date=${initialDate}&sentido=DEPARTURE`
          }}
          route={route}
          fares={fares}
          initialDate={initialDate}
          initialFlights={flights}
          initialOrder={sentidoPedido ?? sentidoPorDefecto ?? "ARRIVAL"}
          initialFirstFlightId={vueloElegido}
          coverage={coverage}
          extras={extras}
          officePickup={officePickupReady(officePickup) ? officePickup : null}
        />
      ) : (
        <AirportCheckoutForm
          key={unified ? initialDirection : undefined}
          unified={unified}
          initialAgency={initialAgency}
          fromAdmin
          lugaresExtra={lugaresExtra}
          route={route}
          fares={fares}
          initialDirection={initialDirection}
          startAtFlights={Boolean(sentidoPedido)}
          openFirstFlight={abrir === "ida"}
          initialFlightId={vueloElegido}
          // «Agregar vuelta» lleva al alta de ida y vuelta, con el día, el sentido y el vuelo.
          roundTripHref={`${creatorHref}&date=${initialDate}&tramos=ida-y-vuelta`}
          initialDate={initialDate}
          initialFlights={flights}
          coverage={coverage}
          extras={extras}
          officePickup={officePickupReady(officePickup) ? officePickup : null}
        />
      )}
    </AirportTransferChoice>
  );
}
