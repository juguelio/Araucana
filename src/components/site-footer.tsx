import { airportPath, officeWhatsApp } from "@/lib/public/seo";
import Link from "next/link";
import { serviciosWeb } from "@/app/reservar/servicio";
import { localizePath } from "@/i18n/config";
import { getI18n } from "@/i18n/server";
import "./site-footer.css";

const instagramUrl = "https://www.instagram.com/viajesaraucana/";
const mapsUrl = "https://www.google.com/maps/search/?api=1&query=Mariano+Moreno+829+San+Martin+de+los+Andes";

/**
 * Pie del sitio público (rediseño 15-dic). Arriba, la cordillera con el Lanín como borde: el verde del pie
 * sube como montaña sobre la página. Abajo: marca y las dos acciones (reservar, WhatsApp), tres columnas
 * (viajar, la empresa, la oficina) y la línea legal con Términos, Privacidad y el acceso del personal.
 */
export async function SiteFooter() {
  const { locale, dict } = await getI18n();
  const f = dict.footer;
  const ir = (path: string) => localizePath(path, locale);
  const viajar = [
    { label: serviciosWeb.aeropuerto[locale], href: ir("/reservar?servicio=aeropuerto") },
    { label: { es: "Traslados al Aeropuerto Chapelco", en: "Chapelco Airport transfers", pt: "Transfer Aeroporto de Chapelco" }[locale], href: ir(airportPath) },
    { label: serviciosWeb.transporte[locale], href: ir("/reservar?servicio=transporte") },
    { label: serviciosWeb.especial[locale], href: ir("/reservar?servicio=especial") },
    { label: f.excursions, href: ir("/excursiones") }
  ];
  const empresa = [
    { label: dict.nav.about, href: ir("/#nosotros") },
    { label: dict.nav.groups, href: ir("/#contacto") },
    { label: f.chile, href: ir("/cruce-a-chile") },
    { label: f.support, href: ir("/soporte") }
  ];
  const anio = new Date().getFullYear();

  return (
    <footer className="pie">
      <svg className="pie-cordillera" viewBox="0 0 1440 120" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
        <path className="pie-cordillera-lejos" d="M0 120V74L70 56 134 70 222 46 294 64 354 56 450 36 534 58 592 48 662 74 752 44 818 62 872 50 942 72 1026 70 1180 46 1262 72 1340 50 1440 66V120Z" />
        <path className="pie-cordillera-cerca" d="M0 120V96L90 84 170 92 280 70 376 88 470 80 578 96 670 86 760 92 850 82 930 88 990 62 1040 32 1080 10 1120 32 1170 62 1230 86 1300 92 1370 84 1440 90V120Z" />
        <path className="pie-cordillera-nieve" d="M1080 10 1040 32 1052 37 1064 30 1078 39 1092 30 1106 37 1120 32Z" />
      </svg>

      <div className="pie-cuerpo">
        <div className="pie-marco">
          <div className="pie-cabecera">
            <Link className="pie-marca" href={ir("/")}>
              <img src="/logo.webp" alt={f.logoAlt} width={176} height={88} />
            </Link>
            <p className="pie-lema">{f.kicker}</p>
            <div className="pie-acciones">
              <Link className="pie-boton pie-boton-reservar" href={ir("/reservar")} prefetch={true}>{f.book}</Link>
              <a className="pie-boton pie-boton-whatsapp" href={officeWhatsApp} target="_blank" rel="noreferrer">{f.whatsapp}</a>
            </div>
          </div>

          <div className="pie-columnas">
            <nav className="pie-columna" aria-labelledby="pie-viajar">
              <h2 id="pie-viajar">{f.travel}</h2>
              <ul>{viajar.map((link) => <li key={link.href}><Link href={link.href}>{link.label}</Link></li>)}</ul>
            </nav>
            <nav className="pie-columna" aria-labelledby="pie-empresa">
              <h2 id="pie-empresa">{f.company}</h2>
              <ul>{empresa.map((link) => <li key={link.href}><Link href={link.href}>{link.label}</Link></li>)}</ul>
            </nav>
            <div className="pie-columna pie-oficina">
              <h2>{f.office}</h2>
              <address>
                {dict.contact.addressA}<br />8370 {dict.contact.addressB}, Neuquén
              </address>
              <p>{dict.contact.addressC}</p>
              <ul>
                <li><a href="tel:+542972420285"><span className="pie-dato">{f.phone}</span> 02972 420285</a></li>
                <li><a href="mailto:info@araucana.com.ar">info@araucana.com.ar</a></li>
                <li><a href={mapsUrl} target="_blank" rel="noreferrer">{dict.contact.directions}</a></li>
                <li>
                  <a className="pie-instagram" href={instagramUrl} target="_blank" rel="noreferrer" aria-label={f.instagramLabel}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4.2" /><circle cx="17.4" cy="6.6" r="1.1" className="pie-instagram-punto" /></svg>
                    @viajesaraucana
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="pie-legal">
            <p>© {anio} La Araucana Viajes S.R.L. {f.legal}</p>
            <ul>
              <li><Link href={ir("/terminos")}>{f.terms}</Link></li>
              <li><Link href={ir("/privacidad")}>{f.privacy}</Link></li>
              <li><a href="/login">{f.login}</a></li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
