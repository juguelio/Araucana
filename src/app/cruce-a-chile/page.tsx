import { getI18n } from "@/i18n/server";
import { localizePath } from "@/i18n/config";
import { PublicSchema } from "@/components/public-schema";
import { commercialMetadata, officeWhatsApp, service } from "@/lib/public/seo";
import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { listPublicRoutes } from "@/lib/booking/repository";

export const revalidate = 300;

const copy = {
  es: {
    title: "Viajes a Chile desde San Martín de los Andes", eyebrow: "Cruce internacional",
    intro: "Contanos a qué ciudad de Chile querés viajar, en qué fechas y cuántos son. Te ayudamos a organizar el traslado y el regreso.",
    action: "Consultar por WhatsApp", message: "Hola, quiero consultar por un viaje a Chile.",
    before: "Antes de viajar", heading: "¿Cómo organizar el cruce?",
    steps: [
      ["Recorrido", "Indicá el punto de partida y el destino. Si necesitás hacer paradas, incluílas en la consulta."],
      ["Fechas y equipaje", "Para cotizar la ida y la vuelta, contanos cuándo regresan y si llevan equipaje de gran tamaño."],
      ["Documentación", "Consultá los requisitos vigentes con las autoridades migratorias de ambos países antes de confirmar el viaje."]
    ]
  },
  en: {
    title: "Trips to Chile from San Martín de los Andes", eyebrow: "Crossing the border",
    intro: "Tell us which city in Chile you’d like to visit, your travel dates and your group size. We’ll help you plan both legs of your trip.",
    action: "Ask on WhatsApp", message: "Hello, I’d like to ask about a trip to Chile.",
    before: "Before you travel", heading: "How do I plan my crossing?",
    steps: [
      ["Itinerary", "Tell us where you’d like to start and end your trip and which stops you need along the way."],
      ["Dates and luggage", "For a round-trip quote, include your return date and let us know if you have oversized luggage."],
      ["Travel documents", "Check current requirements with the immigration authorities of both countries before confirming your trip."]
    ]
  },
  pt: {
    title: "Viagens ao Chile saindo de San Martín de los Andes", eyebrow: "Travessia internacional",
    intro: "Informe a cidade que deseja visitar no Chile, as datas e o número de passageiros. Ajudamos você a planejar a ida e a volta.",
    action: "Consultar pelo WhatsApp", message: "Olá, gostaria de saber mais sobre uma viagem ao Chile.",
    before: "Antes de viajar", heading: "Como organizar a travessia?",
    steps: [
      ["Roteiro", "Informe a origem, o destino e as paradas necessárias ao longo do trajeto."],
      ["Datas e bagagem", "Para uma cotação de ida e volta, inclua a data de retorno e avise se houver bagagem de grande volume."],
      ["Documentação", "Confira os requisitos atuais com as autoridades migratórias dos dois países antes de confirmar a viagem."]
    ]
  }
};

export async function generateMetadata() {
  const { locale } = await getI18n();
  return commercialMetadata("/cruce-a-chile", locale, copy[locale].title, copy[locale].intro, "/home/flota-ruta.webp");
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;

  if (!hours) {
    return `${remainder} min`;
  }

  return remainder ? `${hours} h ${remainder} min` : `${hours} h`;
}

export default async function ChileCrossingPage() {
  const { locale } = await getI18n();
  const t = copy[locale];
  const chileRoutes = (await listPublicRoutes()).filter((route) => route.category === "Chile");

  return (
    <>
      <PublicSchema nodes={[service(localizePath("/cruce-a-chile", locale), t.title, t.intro, ["San Martín de los Andes", "Chile"])]} />
      <main>
        <section className="hero">
          <div className="hero-inner">
            <div className="hero-copy">
              <p className="eyebrow">{t.eyebrow}</p>
              <h1 className="display-title">{t.title}</h1>
              <p className="lead">{t.intro}</p>
              <a className="cream-button" href={officeWhatsApp + "?text=" + encodeURIComponent(t.message)}>
                {t.action}
              </a>
            </div>
          </div>
        </section>
        <section className="page-shell section">
          <p className="eyebrow">{t.before}</p>
          <h2 className="section-title">{t.heading}</h2>
          <div className="stats-grid">
            {t.steps.map(([title, text]) => <div className="plain-card" key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>)}
          </div>
          <div className="route-grid">
            {chileRoutes.map((route) => (
              <Link className="route-card" href={`/rutas/${route.slug}`} key={route.id} prefetch={true}>
                <div className="route-media" />
                <div className="route-body">
                  <span className="route-kicker">Chile</span>
                  <h2 className="route-title">{route.from} → {route.to}</h2>
                  <p className="muted">{route.via} · {formatDuration(route.durationMin)}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
