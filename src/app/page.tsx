import { PublicSchema } from "@/components/public-schema";
import { airportPath, service } from "@/lib/public/seo";
import { BookingInquiry } from "@/components/booking-inquiry";
import { publicBookingEnabled } from "@/lib/booking/public-booking";
import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { WeatherStrip } from "@/components/weather-forecast";
import { getI18n } from "@/i18n/server";
import { LOCALE_TAGS, localizePath, type Locale } from "@/i18n/config";
import { getTripCatalog } from "@/lib/booking/public-trip-catalog";
import { getAirportFares } from "@/lib/airport/fares";
import { minimosPorMoneda, precio } from "@/components/home/tarifas";
import { diaKey, ZONA_OPERATIVA } from "@/lib/booking/schedule-days";
import { PublicTripSearch } from "@/components/public-trip-search";
import { PublicAirportCheckout } from "@/components/public-airport-checkout";
import { ReservaWebProvider } from "@/components/reserva-web";
import { ReservaHome, type PestanaReserva } from "@/components/home/reserva-home";
import { PedidoEspecialForm } from "@/app/reservar/pedido-especial";
import { serviciosWeb } from "@/app/reservar/servicio";
import { ordenarRutasPorCorredor, vanDeAParesIdaYVuelta } from "@/lib/booking/orden-rutas";
import { pedidosEspecialesHabilitados } from "@/lib/special-trips/pedido-web";
import "./home.css";

export const revalidate = 300;
const whatsappUrl = "https://wa.me/5492944649049";
const instagramUrl = "https://www.instagram.com/viajesaraucana/";
const foto = (nombre: string) => `/home/${nombre}.webp`;

function duracion(minutos: number) {
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (!horas) return `${resto} min`;
  return resto ? `${horas} h ${resto} min` : `${horas} h`;
}

/** «A, B y C» en el idioma de la página. */
function enumerar(items: string[], locale: Locale) {
  return new Intl.ListFormat(LOCALE_TAGS[locale], { style: "long", type: "conjunction" }).format(items);
}

/**
 * Home (10-dic): portada con foto, la barra de reserva que abre el buscador real de /reservar, excursiones,
 * traslados con los precios de la base, viajes especiales, por qué La Araucana, grupos y Chile, contacto e
 * Instagram. Ideas tomadas de tiendaleon.com; fotos de @viajesaraucana.
 */
export default async function HomePage() {
  const { locale, dict } = await getI18n();
  const t = dict.homeNueva;
  const home = (path: string) => localizePath(path, locale);
  const [catalog, fares] = await Promise.all([getTripCatalog(), getAirportFares()]);
  const fecha = diaKey(new Date());

  // Precios reales: tarifa de cada sentido del aeropuerto y de cada ruta con horario.
  const aeropuertos = [fares.DEPARTURE, fares.ARRIVAL].filter((tarifa) => tarifa !== null);
  const airportRoute = fares.DEPARTURE ?? fares.ARRIVAL;
  // El catálogo trae salidas futuras con cupo, ordenadas por hora de partida.
  // En la grilla van por tramo, ida y vuelta juntas (SMA⇄Traful, Traful⇄VLA), no mezcladas por hora (11-dic).
  const serviciosConSalida = ordenarRutasPorCorredor(catalog.services.flatMap(({ route, departures: [proxima] }) =>
    proxima ? [{ ruta: route, proxima }] : []
  ), (servicio) => servicio.ruta);
  const rutas = serviciosConSalida.map(servicio => servicio.ruta);
  const horarioLocal = new Intl.DateTimeFormat(LOCALE_TAGS[locale], {
    timeZone: ZONA_OPERATIVA, dateStyle: "medium", timeStyle: "short", hourCycle: "h23"
  });
  const desde = (tarifas: { priceCents: number; currency: string }[]) =>
    tarifas.length ? t.booking.from.replace("{precio}", minimosPorMoneda(tarifas, locale)) : null;
  const lugares = [...new Set(rutas.flatMap((ruta) => [ruta.from, ruta.to]))];

  const aeropuertoHref = (sentido: "DEPARTURE" | "ARRIVAL") =>
    home(`/reservar?servicio=aeropuerto&sentido=${sentido}#buscador`);
  const pestanas: PestanaReserva[] = [];
  if (airportRoute) {
    pestanas.push({
      clave: "aeropuerto", nombre: serviciosWeb.aeropuerto[locale], accion: t.booking.flights,
      ayuda: t.booking.airport, etiqueta: desde(aeropuertos),
      panel: <PublicAirportCheckout route={{ ...airportRoute, specialType: fares.DEPARTURE ? "DEPARTURE" : "ARRIVAL" }} fares={fares} catalog={catalog}
        fecha={fecha} sentido={null} locale={locale} roundTripHref={home("/reservar?servicio=aeropuerto&tramos=ida-y-vuelta")}
        singleHrefs={{ ARRIVAL: aeropuertoHref("ARRIVAL"), DEPARTURE: aeropuertoHref("DEPARTURE") }} />
    });
  }
  if (catalog.services.length) {
    pestanas.push({
      clave: "transporte", nombre: serviciosWeb.transporte[locale], accion: t.trips.seeDepartures,
      ayuda: lugares.length > 1 ? t.booking.transport.replace("{lugares}", enumerar(lugares, locale)) : t.booking.transportFallback,
      etiqueta: desde(rutas),
      panel: <PublicTripSearch catalog={catalog} locale={locale} query={{}} inline />
    });
  }
  pestanas.push({
    clave: "especial", nombre: serviciosWeb.especial[locale], accion: t.special.cta,
      ayuda: t.booking.special, etiqueta: t.booking.specialTag,
    panel: <PedidoEspecialForm habilitado={pedidosEspecialesHabilitados()} initialDate={fecha} />
  });

  const fotosRuta = [foto("destino-sma"), foto("destino-salto"), foto("destino-cascada"), foto("destino-lanin")];
  const viajes = [
    ...(["DEPARTURE", "ARRIVAL"] as const).flatMap(sentido => {
      const tarifa = fares[sentido];
      if (!tarifa) return [];
      return [{
        clave: tarifa.slug, etiqueta: t.trips.airportTag, foto: foto(sentido === "DEPARTURE" ? "flota-camioneta" : "flota-ruta"), alt: "",
        tiempo: t.trips.airportTime, desde: tarifa.from, hacia: tarifa.to, precio: precio(tarifa.priceCents, tarifa.currency, locale),
        salida: null, href: aeropuertoHref(sentido), boton: t.trips.book
      }];
    }),
    ...serviciosConSalida.map(({ ruta, proxima }, indice) => ({
      clave: ruta.slug, etiqueta: t.trips.routeTag, foto: fotosRuta[indice % fotosRuta.length], alt: "",
      tiempo: t.trips.duration.replace("{tiempo}", duracion(ruta.durationMin)), desde: ruta.from, hacia: ruta.to,
      salida: proxima.departureAt, precio: precio(ruta.priceCents, ruta.currency, locale),
      href: home(`/reservar?${new URLSearchParams({ servicio: "transporte", from: ruta.from, to: ruta.to, scheduleId: proxima.id })}#buscador`), boton: t.trips.book
    }))
  ];
  // En escritorio, una columna por tramo (ida arriba, vuelta abajo) cuando todos vienen de a pares.
  const porTramo = vanDeAParesIdaYVuelta(viajes, (viaje) => ({ from: viaje.desde, to: viaje.hacia }));
  const fotosEspeciales = [foto("flota-ruta"), foto("flota-camioneta"), foto("flota-nieve")];
  const fotosExcursiones = [foto("destino-sma"), foto("destino-lanin"), foto("destino-cascada")];
  const conMensaje = (texto: string) => `${whatsappUrl}?text=${encodeURIComponent(texto)}`;

  return (
    <div className="home-nueva">
      <PublicSchema nodes={[
        ...(airportRoute ? [service(home(airportPath), t.trips.airportTag + " Chapelco (CPC)", t.trips.airportTime,
          ["Aeropuerto Chapelco (CPC)", "San Martín de los Andes"])] : []),
        service(home("/reservar?servicio=especial"), t.cards.groupsTitle, t.cards.groupsText, ["San Martín de los Andes"]),
        ...rutas.map(route => service("/rutas/" + route.slug, route.from + " → " + route.to,
          t.trips.routeTag, [route.from, route.to]))
      ]} />
      <section className="home-portada">
        <picture>
          <source media="(max-width: 760px)" srcSet={foto("portada-ruta-movil")} />
          <img className="home-portada-foto" src={foto("portada-ruta")} alt={t.hero.photoAlt} fetchPriority="high" />
        </picture>
        <div className="home-clima"><WeatherStrip /></div>
        <div className="home-portada-texto">
          <p className="home-eyebrow home-eyebrow-claro">{t.hero.eyebrow}</p>
          <h1>{t.hero.title}</h1>
          <p className="home-portada-lead">{t.hero.lead}</p>
        </div>
      </section>

      <main>
        <section id="reservar" className="home-shell home-reserva-zona" aria-label={t.booking.label}>
          <ReservaWebProvider confirmable={publicBookingEnabled} locale={locale}>
            <ReservaHome pestanas={pestanas} textos={{ label: t.booking.label, close: t.booking.close }} />
          </ReservaWebProvider>
        </section>

        <section id="servicios" className="home-shell home-seccion">
          <div className="home-cabecera">
            <div><p className="home-eyebrow">{t.trips.eyebrow}</p><h2>{t.trips.title}</h2></div>
            <p className="home-intro">{t.trips.intro}</p>
          </div>
          {viajes.length ? (
            <div className={`home-grilla home-grilla-viajes${porTramo ? " home-grilla-tramos" : ""}`}>
              {viajes.map((viaje) => (
                <article className="home-viaje" key={viaje.clave}>
                  <div className="home-viaje-foto">
                    <img src={viaje.foto} alt={viaje.alt} loading="lazy" decoding="async" />
                    <span className="home-chip home-chip-claro">{viaje.etiqueta}</span>
                  </div>
                  <div className="home-viaje-cuerpo">
                    <p className="home-viaje-tiempo">{viaje.tiempo}</p>
                    <h3><Link href={viaje.salida ? `/rutas/${viaje.clave}` : home(airportPath)} prefetch={false}>
                      {viaje.desde}{"\u00a0"}<span>→</span> {viaje.hacia}
                    </Link></h3>
                    {viaje.salida && (
                      <p className="home-viaje-salida">
                        {t.trips.nextDeparture} <time dateTime={viaje.salida.toISOString()}>{horarioLocal.format(viaje.salida)}</time>
                      </p>
                    )}
                    <div className="home-viaje-pie">
                      <p><strong>{viaje.precio}</strong>{t.trips.perPerson}</p>
                      <Link className="home-boton home-boton-rojo" href={viaje.href} prefetch={true}>{viaje.boton}</Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : <p className="home-intro">{t.trips.empty}</p>}
        </section>

        <section id="destinos" className="home-shell home-seccion">
          <div className="home-cabecera">
            <div><p className="home-eyebrow">{t.excursions.eyebrow}</p><h2><Link href={home("/excursiones")}>{t.excursions.title} →</Link></h2></div>
            <a className="home-boton home-boton-verde" href={conMensaje(t.excursions.ctaMessage)} target="_blank" rel="noreferrer">{t.excursions.cta}</a>
          </div>
          <div className="home-grilla home-grilla-3 home-carrusel" tabIndex={0} role="region" aria-label={t.excursions.title}>
            {t.excursions.items.map((item, indice) => (
              <article className="home-excursion" key={item.title}>
                <img src={fotosExcursiones[indice]} alt={item.alt} loading="lazy" decoding="async" />
                <div>
                  <span className="home-chip">{t.excursions.soon}</span>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="home-especiales">
          <div className="home-shell home-seccion">
            <div className="home-cabecera">
              <div><p className="home-eyebrow home-eyebrow-claro">{t.special.eyebrow}</p><h2>{t.special.title}</h2></div>
              <Link className="home-boton home-boton-crema" href={home("/reservar?servicio=especial")} prefetch={true}>{t.special.cta}</Link>
            </div>
            <div className="home-grilla home-grilla-3 home-carrusel">
              {t.special.items.map((item, indice) => (
                <Link className="home-especial" key={item.title} href={home("/reservar?servicio=especial")} prefetch={true}>
                  <img src={fotosEspeciales[indice]} alt={item.alt} loading="lazy" decoding="async" />
                  <div><h3>{item.title}</h3><p>{item.text}</p><span className="home-especial-link">{t.special.cta} →</span></div>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section id="nosotros" className="home-porque">
          <div className="home-shell home-porque-grilla">
            <div>
              <p className="home-eyebrow home-eyebrow-claro">{t.why.eyebrow}</p>
              <h2>{t.why.title}</h2>
              <ul>{t.why.reasons.map((razon) => <li key={razon}>{razon}</li>)}</ul>
            </div>
            <div className="home-datos">
              {t.why.facts.map((dato) => <div key={dato.value}><strong>{dato.value}</strong><span>{dato.text}</span></div>)}
            </div>
          </div>
        </section>

        <section className="home-shell home-seccion home-grilla home-grilla-2">
          <a className="home-tarjeta-foto home-tarjeta-grupos" href={conMensaje(t.cards.groupsMessage)} target="_blank" rel="noreferrer">
            <h2>{t.cards.groupsTitle}</h2><p>{t.cards.groupsText}</p><span className="home-boton home-boton-crema">{t.cards.groupsCta}</span>
          </a>
          <Link className="home-tarjeta-foto home-tarjeta-chile" href={home("/cruce-a-chile")} prefetch={true}>
            <h2>{t.cards.chileTitle}</h2><p>{t.cards.chileText}</p><span className="home-boton home-boton-crema">{t.cards.chileCta}</span>
          </Link>
        </section>

        <section id="contacto" className="home-shell home-contacto" aria-labelledby="contacto-titulo">
          <div className="home-contacto-principal">
            <p className="home-eyebrow">{t.contact.eyebrow}</p>
            <h2 id="contacto-titulo">{t.contact.title}</h2>
            <a className="home-boton home-boton-verde" href={whatsappUrl} target="_blank" rel="noreferrer">
              {dict.nav.whatsapp} <span aria-hidden="true">↗</span>
            </a>
            <span className="home-contacto-numero">+54 9 2944 64-9049</span>
            <BookingInquiry locale={locale} />
          </div>
          <div className="home-contacto-oficina">
            <h3>{t.contact.office}</h3>
            <address>{dict.contact.addressA}<br />{dict.contact.addressB}</address>
            <p>{dict.contact.addressC}</p>
            <a href="https://www.google.com/maps/search/?api=1&query=Mariano+Moreno+829+San+Martin+de+los+Andes" target="_blank" rel="noreferrer">
              {dict.contact.directions} <span aria-hidden="true">↗</span>
            </a>
          </div>
          <p className="home-contacto-datos">
            <Link href={home("/soporte")}>{dict.footer.support} →</Link>
            <a href="tel:+542972420285">02972 420285</a>
            <a href="mailto:info@araucana.com.ar">info@araucana.com.ar</a>
            <a href={instagramUrl} target="_blank" rel="noreferrer">
              Instagram · @viajesaraucana <span aria-hidden="true">↗</span>
            </a>
          </p>
        </section>
      </main>
      <a className="floating-whatsapp" href={whatsappUrl} target="_blank" rel="noreferrer" aria-label={dict.nav.whatsapp}><span className="whatsapp-logo" aria-hidden="true"><svg viewBox="0 0 32 32" role="img"><circle cx="16" cy="16" r="16" fill="currentColor" /><path fill="#fff" d="M22.3 18.7c-.3-.2-1.8-.9-2.1-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-1 1.2-.2.2-.4.2-.7.1-.3-.2-1.3-.5-2.5-1.6-.9-.8-1.6-1.8-1.8-2.1-.2-.3 0-.5.1-.7l.5-.6c.2-.2.2-.4.3-.6.1-.2 0-.5 0-.7-.1-.2-.7-1.7-.9-2.3-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.1 1.1-1.1 2.7 0 1.6 1.1 3.1 1.3 3.3.2.2 2.2 3.4 5.4 4.7.8.3 1.4.5 1.9.6.8.2 1.5.2 2 .1.6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1-.2-.3-.3-.6-.4ZM16 6.3a9.7 9.7 0 0 0-8.3 14.7L6.4 26l5.1-1.3A9.7 9.7 0 1 0 16 6.3Zm0 17.8c-1.6 0-3.1-.4-4.5-1.2l-.3-.2-3 .8.8-2.9-.2-.3a8.1 8.1 0 1 1 7.2 3.8Z" /></svg></span></a>
      <SiteFooter />
    </div>
  );
}
