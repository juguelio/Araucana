import { AirportCheckoutForm } from "@/app/reservar/[slug]/airport-checkout-form";
import { RoundTripCheckoutForm } from "@/app/reservar/[slug]/ida-y-vuelta/round-trip-checkout-form";
import type { Locale } from "@/i18n/config";
import { loadAirportCheckoutFlights } from "@/lib/airport/checkout-flights";
import type { AirportFares } from "@/lib/airport/fares";
import { getAirportExtras } from "@/lib/airport/extras-settings";
import { getAirportOfficePickup, officePickupReady } from "@/lib/airport/office-pickup";
import { getAirportCoverage } from "@/lib/airport/pickup-zone-settings";
import { airportPlaces, type TripCatalog } from "@/lib/booking/public-trip-catalog";
import { pagoOnlineHabilitado } from "@/lib/payments/online-config";

/**
 * El checkout web del aeropuerto en una sola pantalla: vuelo, lugar y datos.
 * Lo usan `/reservar/<tramo del aeropuerto>` y la pestaña «Aeropuerto» de `/reservar`, para que las dos
 * muestren lo mismo y no haya un buscador que después mande a otra página.
 */
export async function PublicAirportCheckout({ route, fares, catalog, fecha, sentido, vuelo, locale, roundTripHref, singleHrefs, idaYVuelta = false, abrirVuelta = false }: {
  route: { slug: string; priceCents: number; currency: string; specialType?: string | null };
  fares: AirportFares;
  catalog: TripCatalog;
  /** Día del vuelo (YYYY-MM-DD). */
  fecha: string;
  /** Llegada o salida ya elegida en otra pantalla: entra directo a la lista de vuelos. */
  sentido?: "ARRIVAL" | "DEPARTURE" | null;
  vuelo?: string;
  locale: Locale;
  /** «Agregar vuelta» lleva acá; la cruz de la vuelta vuelve a `singleHrefs` (los dos, en `/reservar`). */
  roundTripHref?: string;
  singleHrefs?: { ARRIVAL: string; DEPARTURE: string };
  /** Ida y vuelta: los dos vuelos y los dos lugares en una sola planilla (necesita tarifa en los dos sentidos). */
  idaYVuelta?: boolean;
  abrirVuelta?: boolean;
}) {
  const [vuelos, coverage, extras, officePickup] = await Promise.all([
    loadAirportCheckoutFlights(fecha), getAirportCoverage(), getAirportExtras(), getAirportOfficePickup()
  ]);
  const officePickupListo = officePickupReady(officePickup) ? officePickup : null;
  if (idaYVuelta && fares.ARRIVAL && fares.DEPARTURE) {
    const llegada = fares.ARRIVAL;
    return (
      <RoundTripCheckoutForm locale={locale} pagoOnline={pagoOnlineHabilitado()}
        lugaresExtra={airportPlaces(catalog, locale)}
        route={{ slug: llegada.slug, from: llegada.from, to: llegada.to, priceCents: llegada.priceCents, currency: llegada.currency }}
        fares={{ ARRIVAL: fares.ARRIVAL, DEPARTURE: fares.DEPARTURE }}
        initialDate={fecha}
        initialFlights={vuelos}
        initialOrder={sentido === "DEPARTURE" ? "DEPARTURE" : "ARRIVAL"}
        abrirLaVuelta={abrirVuelta}
        initialFirstFlightId={vuelo}
        singleHrefs={singleHrefs}
        coverage={coverage}
        extras={extras}
        officePickup={officePickupListo}
      />
    );
  }
  return (
    <AirportCheckoutForm locale={locale}
      lugaresExtra={airportPlaces(catalog, locale)}
      initialDirection={sentido ?? (route.specialType === "DEPARTURE" ? "DEPARTURE" : "ARRIVAL")}
      startAtFlights={Boolean(sentido)}
      initialFlightId={vuelo}
      fares={fares}
      route={{ slug: route.slug, priceCents: route.priceCents, currency: route.currency }}
      roundTripHref={roundTripHref}
      initialDate={fecha}
      initialFlights={vuelos}
      coverage={coverage}
      officePickup={officePickupListo}
      extras={{ zoneExtraCents: extras.zoneExtraCents, sportsLuggageCents: extras.sportsLuggageCents }}
    />
  );
}
