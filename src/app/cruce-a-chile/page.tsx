import { commercialMetadata } from "@/lib/public/seo";
import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { listPublicRoutes } from "@/lib/booking/repository";

export const revalidate = 300;

export const metadata = commercialMetadata("/cruce-a-chile", "es", "Viajes a Chile desde San Martín de los Andes",
  "Consultá por traslados a Chile desde San Martín de los Andes. Indicá tu destino, las fechas de ida y vuelta y el tamaño del grupo para organizar el cruce.",
  "/home/flota-ruta.webp", false);

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;

  if (!hours) {
    return `${remainder} min`;
  }

  return remainder ? `${hours} h ${remainder} min` : `${hours} h`;
}

export default async function ChileCrossingPage() {
  const chileRoutes = (await listPublicRoutes()).filter((route) => route.category === "Chile");

  return (
    <>
      <main>
        <section className="hero">
          <div className="hero-inner">
            <div className="hero-copy">
              <p className="eyebrow">Cruce internacional</p>
              <h1 className="display-title">
                Viajes a <em>Chile</em> desde San Martín de los Andes
              </h1>
              <p className="lead">
                Contanos a qué ciudad de Chile querés viajar, en qué fechas y cuántos son. Te ayudamos a organizar el traslado y el regreso.
              </p>
              <a className="cream-button" href="https://wa.me/5492944649049?text=Hola%2C%20quiero%20consultar%20por%20un%20viaje%20a%20Chile.">
                Consultar por WhatsApp
              </a>
            </div>
          </div>
        </section>

        <section className="page-shell section">
          <p className="eyebrow">Antes de viajar</p>
          <h2 className="section-title">¿Cómo organizar el cruce?</h2>
          <div className="stats-grid">
            <div className="plain-card">
              <h3>Recorrido</h3>
              <p>Indicá el punto de partida y el destino. Si necesitás hacer paradas, incluílas en la consulta.</p>
            </div>
            <div className="plain-card">
              <h3>Fechas y equipaje</h3>
              <p>Para cotizar la ida y la vuelta, contanos cuándo regresan y si llevan equipaje de gran tamaño.</p>
            </div>
            <div className="plain-card">
              <h3>Documentación</h3>
              <p>Consultá los requisitos vigentes con las autoridades migratorias de ambos países antes de confirmar el viaje.</p>
            </div>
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
