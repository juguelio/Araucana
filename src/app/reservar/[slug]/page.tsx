import { publicBookingEnabled } from "@/lib/booking/public-booking";
import { localizePath } from "@/i18n/config";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { SiteFooter } from "@/components/site-footer";
import { getPublicRouteBySlug } from "@/lib/booking/repository";
import { getAirportFares } from "@/lib/airport/fares";
import { getChapelcoAvailability } from "@/lib/chapelco/repository";
import { getTripCatalog } from "@/lib/booking/public-trip-catalog";
import { PublicAirportCheckout } from "@/components/public-airport-checkout";
import { PublicTripSearch } from "@/components/public-trip-search";
import { getI18n } from "@/i18n/server";
import { ChapelcoCheckoutForm } from "./chapelco-checkout-form";

export const revalidate = 300;

type ReservationPageProps = {
  params: Promise<{
    slug: string;
  }>;
  searchParams?: Promise<{
    scheduleId?: string;
    returnScheduleId?: string;
    from?: string;
    to?: string;
    tramos?: string;
    /** Día elegido (YYYY-MM-DD) para el flujo del aeropuerto: permite linkear "vuelos del 20/10". */
    date?: string;
    /** Llegada o salida elegida en la tarjeta de otra pantalla (ida y vuelta): entra directo al vuelo. */
    sentido?: string;
    /** Vuelo ya elegido al destildar «¿Ida y vuelta?»: se conserva. */
    vuelo?: string;
  }>;
};

function formatPrice(cents: number, currency: string) {
  if (cents <= 0) {
    return "Consultar";
  }

  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(cents / 100);
}

function todayInputValue() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Salta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function initialChapelcoServiceDate(route: { serviceStartDate?: string | null }) {
  const today = todayInputValue();

  if (route.serviceStartDate && today < route.serviceStartDate) {
    return route.serviceStartDate;
  }

  return today;
}

export default async function ReservationPage({ params, searchParams }: ReservationPageProps) {
  if (!publicBookingEnabled) redirect(localizePath("/reservar", (await getI18n()).locale));
  const { slug } = await params;
  const query = await searchParams;
  const [route, {locale}] = await Promise.all([getPublicRouteBySlug(slug), getI18n()]);

  if (!route) {
    notFound();
  }

  if (route.bookingMode === "AIRPORT") {
    // El día puede venir en el link (?date=YYYY-MM-DD); si no, se arranca en hoy.
    const fechaDelLink = typeof query?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.date) ? query.date : null;
    const fecha = fechaDelLink ?? todayInputValue();
    const [tarifas, catalog] = await Promise.all([getAirportFares(), getTripCatalog()]);
    const sentidoPedido = query?.sentido === "ARRIVAL" || query?.sentido === "DEPARTURE" ? query.sentido : null;
    const vueloElegido = typeof query?.vuelo === "string" && /^[\w-]{1,64}$/.test(query.vuelo) ? query.vuelo : undefined;
    const iguales = tarifas.ARRIVAL && tarifas.DEPARTURE && tarifas.ARRIVAL.priceCents === tarifas.DEPARTURE.priceCents;

    return (
      <>
        <main className="page-shell section">
          <div className="section-head checkout-head">
            <div>
              <p className="eyebrow">Reserva web</p>
              <h1 className="section-title">
                {route.from} - {route.to}
              </h1>
            </div>
            <div className="route-summary plain-card">
              <span>{route.via}</span>
              {iguales ? (
                <strong>{formatPrice(tarifas.ARRIVAL!.priceCents, tarifas.ARRIVAL!.currency)} por persona</strong>
              ) : (
                <strong>
                  {tarifas.ARRIVAL ? `Llegada ${formatPrice(tarifas.ARRIVAL.priceCents, tarifas.ARRIVAL.currency)}` : "Llegada sin tarifa"}
                  {" · "}
                  {tarifas.DEPARTURE ? `Salida ${formatPrice(tarifas.DEPARTURE.priceCents, tarifas.DEPARTURE.currency)}` : "Salida sin tarifa"}
                  {" por persona"}
                </strong>
              )}
            </div>
          </div>
          <PublicAirportCheckout route={route} fares={tarifas} catalog={catalog} fecha={fecha}
            sentido={sentidoPedido} vuelo={vueloElegido} locale={locale} />
        </main>
        <SiteFooter />
      </>
    );
  }

  if (route.bookingMode === "CHAPELCO") {
    const availability = await getChapelcoAvailability(route.id, initialChapelcoServiceDate(route));

    return (
      <>
        <main className="page-shell section">
          <div className="section-head checkout-head">
            <div>
              <p className="eyebrow">Reserva web</p>
              <h1 className="section-title">
                {route.from} - {route.to}
              </h1>
            </div>
            <div className="route-summary plain-card">
              <span>{route.via}</span>
              <strong>{formatPrice(route.priceCents, route.currency)} por persona</strong>
            </div>
          </div>

          <section className="checkout-intro">
            <div>
              <p className="eyebrow">{route.category}</p>
              <h2 className="route-title">Reserva tu traslado</h2>
              <p className="lead">{route.description}</p>
            </div>
            <div className="stats-grid checkout-stats">
              <div className="stat-card">
                <strong>08:30 · 09:00 · 10:30 · 12:00</strong>
                <span>Subidas</span>
              </div>
              <div className="stat-card">
                <strong>17:00</strong>
                <span>Bajadas desde</span>
              </div>
            </div>
          </section>

          <ChapelcoCheckoutForm route={route} initialAvailability={availability} />
        </main>
        <SiteFooter />
      </>
    );
  }

  const catalog = await getTripCatalog();
  return (
    <>
      <main className="page-shell section">
        <div className="section-head checkout-head">
          <h1 className="section-title">Reservá tu viaje</h1>
        </div>
        <PublicTripSearch key={JSON.stringify([slug, query])} catalog={catalog} locale={locale} query={query} checkoutSlug={slug} />
      </main>
      <SiteFooter />
    </>
  );
}
