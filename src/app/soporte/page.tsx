import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { PublicSchema } from "@/components/public-schema";
import { precio } from "@/components/home/tarifas";
import { localizePath, LOCALE_TAGS, type Locale } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import { getAirportFares, type AirportFares } from "@/lib/airport/fares";
import { listPublicRoutes } from "@/lib/booking/repository";
import { airportPath, commercialMetadata, officeWhatsApp } from "@/lib/public/seo";
import { SITE_ORIGIN } from "@/lib/public/site-origin";
import styles from "./support.module.css";

const copy = {
  es: {
    title: "Preguntas frecuentes sobre traslados y excursiones",
    intro: "Tarifas de Chapelco, pasajes entre localidades y consultas para organizar tu viaje desde San Martín de los Andes.",
    price: "¿Cuánto cuesta el traslado al Aeropuerto Chapelco?",
    ARRIVAL: "Del aeropuerto a San Martín de los Andes", DEPARTURE: "De San Martín de los Andes al aeropuerto",
    unit: "por persona", ask: "Consultanos la tarifa para tu vuelo por WhatsApp.",
    flight: "¿Dónde me buscan para ir a Chapelco?",
    pickup: "El traslado es puerta a puerta. Elegí el vuelo que sale de Chapelco e indicá la dirección de tu alojamiento en San Martín de los Andes. Si llegás en avión, elegí el vuelo de llegada y tu destino en la ciudad.",
    routes: "¿Qué recorridos de transporte público puedo consultar?",
    schedule: "En el buscador elegí origen, destino y fecha para ver los horarios y lugares disponibles. Cada tramo tiene su propia tarifa.",
    group: "¿Cómo pido una combi privada para mi grupo?",
    quote: "En Viaje especial indicá el recorrido, la fecha y la cantidad de pasajeros. La oficina te envía una cotización. El pedido queda pendiente de confirmación.",
    tours: "¿Cómo consulto por una excursión?",
    dates: "Revisá las salidas publicadas en Excursiones. Si todavía no hay fechas, escribinos por WhatsApp con el destino, los días que vas a estar en la zona y el tamaño del grupo. El mensaje es una consulta.",
    change: "¿Cómo solicito un cambio de fecha o un reembolso?",
    contact: "Escribinos por WhatsApp con el código de reserva y la fecha del viaje. La oficina revisará tu caso según las condiciones de contratación.",
    office: "¿Dónde está la oficina de La Araucana?", more: "Ver detalles"
  },
  en: {
    title: "Transfers and tours FAQ",
    intro: "Chapelco Airport fares, bus routes and help planning your journey from San Martín de los Andes.",
    price: "How much is a Chapelco Airport transfer?",
    ARRIVAL: "From the airport to San Martín de los Andes", DEPARTURE: "From San Martín de los Andes to the airport",
    unit: "per person", ask: "Ask us about the fare for your flight on WhatsApp.",
    flight: "Where will you pick me up for Chapelco Airport?",
    pickup: "The transfer is door to door. Choose your departing flight and enter your accommodation address in San Martín de los Andes. If you’re flying in, select your arriving flight and your destination in town.",
    routes: "Which bus routes can I look up?",
    schedule: "Select your departure point, destination and date to see schedules and available seats. Each leg has its own fare.",
    group: "How can I request a private van for my group?",
    quote: "Under Private trip, enter your itinerary, date and number of passengers. Our office will send a quote. The booking still needs confirmation.",
    tours: "How do I enquire about a tour?",
    dates: "Check the published dates under Tours. If no dates are listed yet, send us your destination, travel dates and group size on WhatsApp. A message is an enquiry only.",
    change: "How do I request a date change or a refund?",
    contact: "Send your booking code and travel date on WhatsApp. Our office will review your request according to the booking terms.",
    office: "Where is the La Araucana office?", more: "View details"
  },
  pt: {
    title: "Perguntas frequentes sobre transfers e passeios",
    intro: "Tarifas do Aeroporto de Chapelco, passagens entre cidades e orientações para viajar a partir de San Martín de los Andes.",
    price: "Quanto custa o transfer para o Aeroporto de Chapelco?",
    ARRIVAL: "Do aeroporto a San Martín de los Andes", DEPARTURE: "De San Martín de los Andes ao aeroporto",
    unit: "por pessoa", ask: "Consulte a tarifa do seu voo pelo WhatsApp.",
    flight: "Onde vocês me buscam para ir ao Aeroporto de Chapelco?",
    pickup: "O transfer é de porta a porta. Escolha seu voo de partida e informe o endereço da hospedagem em San Martín de los Andes. Se chegar de avião, selecione o voo de chegada e o destino na cidade.",
    routes: "Quais trajetos de transporte público posso consultar?",
    schedule: "Selecione origem, destino e data para ver os horários e lugares disponíveis. Cada trecho tem sua própria tarifa.",
    group: "Como solicito uma van privativa para meu grupo?",
    quote: "Em Viagem especial, informe o roteiro, a data e o número de passageiros. A equipe envia um orçamento. A reserva ainda depende de confirmação.",
    tours: "Como faço para consultar um passeio?",
    dates: "Confira as datas publicadas em Passeios. Se ainda não houver datas, envie pelo WhatsApp o destino, o período da visita e o número de pessoas. A mensagem é apenas uma consulta.",
    change: "Como peço uma mudança de data ou um reembolso?",
    contact: "Envie o código da reserva e a data da viagem pelo WhatsApp. Nossa equipe analisará o pedido de acordo com as condições de contratação.",
    office: "Onde fica a agência La Araucana?", more: "Ver detalhes"
  }
};

function prices(locale: Locale, fares: AirportFares) {
  const t = copy[locale];
  return (["ARRIVAL", "DEPARTURE"] as const).flatMap(direction => {
    const fare = fares[direction];
    return fare ? [`${t[direction]} · ${precio(fare.priceCents, fare.currency, locale)} ${t.unit}.`] : [];
  }).join(" ") || t.ask;
}

export async function generateMetadata() {
  const { locale } = await getI18n();
  return commercialMetadata("/soporte", locale, copy[locale].title, copy[locale].intro);
}

export default async function SupportPage() {
  const [{ locale, dict }, fares, routes] = await Promise.all([getI18n(), getAirportFares(), listPublicRoutes()]);
  const t = copy[locale];
  const trips = routes.map(route => route.from + " → " + route.to).join(" · ");
  const questions = [
    [t.price, prices(locale, fares), airportPath],
    [t.flight, t.pickup, "/reservar?servicio=aeropuerto#buscador"],
    [t.routes, trips ? trips + ". " + t.schedule : t.schedule, "/reservar?servicio=transporte#buscador"],
    [t.group, t.quote, "/reservar?servicio=especial#buscador"],
    [t.tours, t.dates, "/excursiones"],
    [t.change, t.contact, "/terminos"],
    [t.office, `${dict.contact.addressA}, ${dict.contact.addressB}, Neuquén, Argentina. ${dict.contact.addressC}.`, "/#contacto"]
  ];

  return <>
    <PublicSchema nodes={[{
      "@type": "FAQPage", name: t.title, inLanguage: LOCALE_TAGS[locale], url: SITE_ORIGIN + localizePath("/soporte", locale),
      mainEntity: questions.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } }))
    }]} />
    <main className={`page-shell section ${styles.page}`}>
      <header>
        <p className="eyebrow">La Araucana</p>
        <h1 className="section-title">{t.title}</h1>
        <p className="lead">{t.intro}</p>
        <a className="button" href={officeWhatsApp}>{dict.nav.whatsapp} ↗</a>
      </header>
      <div className={styles.questions}>
        {questions.map(([question, answer, href], index) => (
          <details key={question} open={index === 0}>
            <summary>{question}</summary>
            <p>{answer}</p>
            <Link href={localizePath(href, locale)} aria-label={t.more + " · " + question}>{t.more} →</Link>
          </details>
        ))}
      </div>
    </main>
    <SiteFooter />
  </>;
}
