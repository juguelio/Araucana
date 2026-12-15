import { commercialMetadata } from "@/lib/public/seo";
import { publicBookingEnabled } from "@/lib/booking/public-booking";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteFooter } from "@/components/site-footer";
import { getI18n } from "@/i18n/server";
import { localizePath } from "@/i18n/config";
import { PublicTripSearch } from "@/components/public-trip-search";
import { PublicAirportCheckout } from "@/components/public-airport-checkout";
import { getTripCatalog } from "@/lib/booking/public-trip-catalog";
import { airportSlugFromSelection } from "@/lib/booking/public-search";
import { getAirportFares } from "@/lib/airport/fares";
import { diaKey } from "@/lib/booking/schedule-days";
import { servicioDeRutas, serviciosWeb, type ServicioWeb } from "./servicio";
import { ReservaWebProvider } from "@/components/reserva-web";
import { pedidosEspecialesHabilitados } from "@/lib/special-trips/pedido-web";
import { PedidoEspecialForm } from "./pedido-especial";
import styles from "./reservar.module.css";

export const revalidate = 300;

export async function generateMetadata() {
  const { locale } = await getI18n();
  const [title, description] = {
    es: ["Pasajes y traslados en San Martín de los Andes", "Consultá precios y horarios para viajar a Villa Traful y Villa La Angostura. Elegí tu vuelo de Chapelco o pedí una cotización para una combi privada."],
    en: ["Bus tickets and transfers in San Martín de los Andes", "Check fares and schedules for Villa Traful and Villa La Angostura, select a Chapelco Airport flight or request a private van quote."],
    pt: ["Passagens e transfers em San Martín de los Andes", "Consulte tarifas e horários para Villa Traful e Villa La Angostura, escolha seu voo em Chapelco ou peça um orçamento para uma van privativa."]
  }[locale];
  return commercialMetadata("/reservar", locale, title, description);
}

type RoutesPageProps = {
  searchParams?: Promise<{
    from?: string; to?: string; date?: string; tramos?: string; scheduleId?: string; returnScheduleId?: string;
    /** Pestaña del buscador: el pasajero reserva el traslado al aeropuerto o el transporte público. */
    servicio?: string;
    /** Aeropuerto: llegada o salida ya elegida (viene del lugar «Aeropuerto» de la otra pestaña). */
    sentido?: string;
    vuelo?: string;
    /** Ida y vuelta del aeropuerto: se llegó desde «Agregar vuelta» y la vuelta abre sus opciones. */
    abrir?: string;
  }>;
};

/**
 * «Reservá tu viaje» (antes `/rutas`): el buscador con las pestañas Aeropuerto, Transporte público y
 * Viaje especial. `/rutas` redirige acá con la misma búsqueda.
 */
export default async function ReservarPage({ searchParams }: RoutesPageProps) {
  const { locale, dict } = await getI18n();
  const t = dict.routes;
  const params = await searchParams;
  const from = params?.from?.trim() ?? "";
  const to = params?.to?.trim() ?? "";
  const date = params?.date?.trim() ?? "";
  const idaYVuelta = params?.tramos?.trim() === "ida-y-vuelta";
  // Un tramo de aeropuerto elegido en un link viejo (`from=aeropuerto:<slug>`) abre la pestaña Aeropuerto.
  if (airportSlugFromSelection(from) ?? airportSlugFromSelection(to)) {
    const query = new URLSearchParams({ servicio: "aeropuerto" });
    if (idaYVuelta) query.set("tramos", "ida-y-vuelta");
    if (date) query.set("date", date);
    redirect(localizePath(`/reservar?${query}`, locale));
  }

  // El buscador se ve siempre; con la reserva online apagada no hay botón para confirmar (ReservaWebProvider).
  const [catalog, fares] = await Promise.all([getTripCatalog(), getAirportFares()]);
  const airportRoute = fares?.DEPARTURE ?? fares?.ARRIVAL ?? null;
  const servicio = servicioDeRutas({ pedido: params?.servicio, hayAeropuerto: Boolean(airportRoute),
    query: { from, to, tramos: params?.tramos, scheduleId: params?.scheduleId } });
  const sentido = params?.sentido === "ARRIVAL" || params?.sentido === "DEPARTURE" ? params.sentido : null;
  const vuelo = params?.vuelo && /^[\w-]{1,64}$/.test(params.vuelo) ? params.vuelo : undefined;
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : diaKey(new Date());
  const aeropuertoHref = localizePath("/reservar?servicio=aeropuerto", locale);
  const tripQuery = { from, to, date, tramos: params?.tramos, scheduleId: params?.scheduleId, returnScheduleId: params?.returnScheduleId };

  return (
    <>
      <main className="page-shell section">
        <div className="section-head">
          <div>
            <p className="eyebrow">{t.title}</p>
            <h1 className={`section-title ${styles.titulo}`}>{t.subtitle}</h1>
          </div>
        </div>
        <ReservaWebProvider confirmable={publicBookingEnabled} locale={locale}>
          <section id="buscador" className={styles.reserva} aria-label={{es: "Reservar", en: "Book", pt: "Reservar"}[locale]}>
            <nav className={styles.servicios} aria-label={{es: "Servicio", en: "Service", pt: "Serviço"}[locale]}>
              {(Object.keys(serviciosWeb) as ServicioWeb[]).filter((key) => key !== "aeropuerto" || airportRoute).map((key) => (
                <Link key={key} className="ghost-button" aria-current={servicio === key ? "page" : undefined}
                  href={localizePath(`/reservar?servicio=${key}`, locale) + "#buscador"} scroll={false}>
                  {serviciosWeb[key][locale]}
                </Link>
              ))}
            </nav>
            {servicio === "especial" ? (
              <PedidoEspecialForm fares={airportRoute ? fares : undefined} habilitado={pedidosEspecialesHabilitados()} initialDate={fecha} />
            ) : servicio === "aeropuerto" && airportRoute ? (
              <PublicAirportCheckout key={JSON.stringify([idaYVuelta, sentido, vuelo, fecha, params?.abrir])} route={{...airportRoute, specialType: fares.DEPARTURE ? "DEPARTURE" : "ARRIVAL"}} fares={fares} catalog={catalog} fecha={fecha}
                sentido={sentido} vuelo={vuelo} locale={locale}
                idaYVuelta={idaYVuelta} abrirVuelta={params?.abrir === "vuelta"}
                roundTripHref={localizePath("/reservar?servicio=aeropuerto&tramos=ida-y-vuelta", locale)}
                singleHrefs={{ ARRIVAL: aeropuertoHref, DEPARTURE: aeropuertoHref }} />
            ) : catalog.services.length ? (
              <PublicTripSearch key={JSON.stringify(tripQuery)} catalog={catalog} locale={locale} query={tripQuery} inline />
            ) : (
              <div className="empty-search-state"><strong>{t.empty}</strong><p>{t.emptyHint}</p></div>
            )}
          </section>
        </ReservaWebProvider>
      </main>
      <SiteFooter />
    </>
  );
}
