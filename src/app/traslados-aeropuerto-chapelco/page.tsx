import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { precio } from "@/components/home/tarifas";
import { localizePath } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { getAirportFares } from "@/lib/airport/fares";
import { PublicSchema } from "@/components/public-schema";
import { airportPath, commercialMetadata, service, officeWhatsApp } from "@/lib/public/seo";
import styles from "./airport.module.css";

const copy = {
  es: {
    title: "Traslados entre el Aeropuerto Chapelco y San Martín de los Andes",
    description: "Viajá puerta a puerta entre el Aeropuerto Chapelco (CPC) y tu alojamiento en San Martín de los Andes. Consultá la tarifa por persona y elegí tu vuelo de ida o vuelta.",
    ARRIVAL: "Del aeropuerto a tu alojamiento", DEPARTURE: "De tu alojamiento al aeropuerto",
    arrival: "Elegí el día y el vuelo que llega a Chapelco. Indicá dónde te alojás en San Martín de los Andes para organizar la llegada.",
    departure: "Indicá tu dirección de salida en San Martín y seleccioná el vuelo que sale de Chapelco. Coordinamos a qué hora pasamos a buscarte según tu vuelo.",
    unit: "por persona", choose: "Elegir vuelo", both: "Ver ida y vuelta", help: "¿No encontrás tu vuelo?",
    advice: "Mandanos por WhatsApp la fecha, el número de vuelo y cuántas personas viajan. Si viajás en grupo y preferís una combi privada, podés pedir una cotización para tu recorrido.",
    group: "Cotizar una combi privada", message: "Hola, quiero consultar por un traslado al aeropuerto de Chapelco."
  },
  en: {
    title: "Chapelco Airport transfers to and from San Martín de los Andes",
    description: "Travel door to door between Chapelco Airport (CPC) and your accommodation in San Martín de los Andes. Check fares per passenger and select your flight.",
    ARRIVAL: "Airport to your accommodation", DEPARTURE: "Your accommodation to the airport",
    arrival: "Choose your arrival date and flight into Chapelco. Enter the address where you’re staying in San Martín de los Andes for drop-off.",
    departure: "Enter your pickup address in San Martín and select your flight out of Chapelco. We arrange pickup around your flight time.",
    unit: "per person", choose: "Choose flight", both: "See round trips", help: "Can’t find your flight?",
    advice: "Send us the date, flight number and group size on WhatsApp. If you’d prefer a private van for your group, request a quote for your itinerary.",
    group: "Get a private van quote", message: "Hi, I’d like to ask about a Chapelco Airport transfer."
  },
  pt: {
    title: "Transfer entre o Aeroporto de Chapelco e San Martín de los Andes",
    description: "Viaje de porta a porta entre o Aeroporto de Chapelco (CPC) e sua hospedagem em San Martín de los Andes. Confira a tarifa por pessoa e escolha seu voo.",
    ARRIVAL: "Do aeroporto à sua hospedagem", DEPARTURE: "Da sua hospedagem ao aeroporto",
    arrival: "Escolha a data e o voo de chegada a Chapelco. Informe o endereço da sua hospedagem em San Martín de los Andes para o desembarque.",
    departure: "Informe o endereço de saída em San Martín e escolha seu voo partindo de Chapelco. Combinamos a saída de acordo com o horário do voo.",
    unit: "por pessoa", choose: "Escolher voo", both: "Ver ida e volta", help: "Não encontrou seu voo?",
    advice: "Envie a data, o número do voo e a quantidade de passageiros pelo WhatsApp. Se preferir uma van exclusiva para seu grupo, peça um orçamento para o trajeto.",
    group: "Cotar uma van privativa", message: "Olá, gostaria de consultar um transfer para o Aeroporto de Chapelco."
  }
};

export async function generateMetadata() {
  const { locale } = await getI18n();
  const t = copy[locale];
  return commercialMetadata(airportPath, locale, t.title, t.description, "/home/flota-ruta.webp");
}

export default async function AirportPage() {
  const [{ locale }, fares] = await Promise.all([getI18n(), getAirportFares()]);
  const t = copy[locale];
  const booking = (query: string) => localizePath("/reservar?servicio=" + query + "#buscador", locale);
  const transfer = service(localizePath(airportPath, locale), t.title, t.description,
    ["Aeropuerto Chapelco (CPC)", "San Martín de los Andes"]);
  const offers = (["ARRIVAL", "DEPARTURE"] as const).flatMap(direction => {
    const fare = fares[direction];
    return fare ? [{
      "@type": "Offer", name: t[direction], priceCurrency: fare.currency,
      price: (fare.priceCents / 100).toFixed(2), url: transfer.url + "#" + direction
    }] : [];
  });
  return <>
    <PublicSchema nodes={[{ ...transfer, offers }]} />
    <main className={`page-shell ${styles.page}`}>
      <header className={styles.intro}>
        <div>
          <p className="eyebrow">Chapelco · CPC</p>
          <h1>{t.title}</h1>
          <p>{t.description}</p>
          {fares.ARRIVAL && fares.DEPARTURE && <Link href={booking("aeropuerto&tramos=ida-y-vuelta")}>{t.both} →</Link>}
        </div>
        <img src="/home/flota-ruta.webp" alt="" fetchPriority="high" />
      </header>
      <div className={styles.options}>
        {(["ARRIVAL", "DEPARTURE"] as const).map(direction => {
          const fare = fares[direction];
          return fare && <section id={direction} key={direction}>
            <h2>{t[direction]}</h2>
            <p>{direction === "ARRIVAL" ? t.arrival : t.departure}</p>
            <div>
              <span><strong>{precio(fare.priceCents, fare.currency, locale)}</strong> {t.unit}</span>
              <Link className="button" href={booking("aeropuerto&sentido=" + direction)}>{t.choose} →</Link>
            </div>
          </section>;
        })}
      </div>
      <section className={styles.help}>
        <h2>{t.help}</h2>
        <p>{t.advice}</p>
        <a href={officeWhatsApp + "?text=" + encodeURIComponent(t.message)}>WhatsApp ↗</a>
        <Link href={booking("especial")}>{t.group} →</Link>
      </section>
    </main>
    <SiteFooter />
  </>;
}
