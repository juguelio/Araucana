import { TemporalLocaleProvider } from "@/components/temporal/locale";
import type { Metadata } from "next";
import Link from "next/link";
import { Archivo_Narrow, Poppins } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { LanguageSwitcher } from "@/components/language-switcher";
import { SITE_ORIGIN } from "@/lib/public/site-origin";
import { MobileNav } from "@/components/mobile-nav";
import { WeatherChip } from "@/components/weather-chip";
import { WebVitals } from "@/components/web-vitals";
import { currentPath, getI18n } from "@/i18n/server";
import { LOCALE_TAGS, localizePath, type Locale } from "@/i18n/config";
import { getAppUserFromToken } from "@/lib/auth/service";
import { currentTraveler } from "@/lib/traveler/session";
import { getDefaultPathForRole } from "@/lib/auth/roles";
import { SearchableSelects } from "@/components/searchable-selects";
import { OFFLINE_ADMIN_PATH } from "@/lib/admin-offline/session";
import "./globals.css";
import "./site-header.css";
import "./sitio-publico.css";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-poppins"
});

/* Títulos del sitio público (15-dic): `--display` pedía «Arial Narrow», que sólo trae macOS (y Windows con
   Office). Sin ella el navegador caía en Impact (Windows) o en una sans ancha (Android/Linux), así que la
   portada cambiaba de cara según el equipo. Archivo Narrow es la condensada más parecida y se sirve desde
   el propio sitio (next/font); la variable va en <html> para que :root/body la puedan usar. */
const display = Archivo_Narrow({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap"
});

/** Metadatos y `hreflang` por idioma: la misma página declarada en ES, EN y PT. */
export async function generateMetadata(): Promise<Metadata> {
  const { locale, dict } = await getI18n();
  const path = (await currentPath()).split("?")[0];
  const languages = Object.fromEntries(
    (Object.keys(LOCALE_TAGS) as Locale[]).map((item) => [LOCALE_TAGS[item], localizePath(path, item)])
  );

  return {
    metadataBase: new URL(SITE_ORIGIN),
    title: dict.meta.title,
    description: dict.meta.description,
    alternates: { canonical: localizePath(path, locale), languages },
    openGraph: { locale: LOCALE_TAGS[locale], title: dict.meta.title, description: dict.meta.description }
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [{ locale, dict }, path] = await Promise.all([getI18n(), currentPath()]);
  if (path.startsWith("/agencias/widget/") || path.startsWith("/voucher/viaje-especial/") || path === OFFLINE_ADMIN_PATH) {
    return <html lang={LOCALE_TAGS[locale]}><body className={poppins.variable}>
      <TemporalLocaleProvider locale={locale}>{children}</TemporalLocaleProvider>
    </body></html>;
  }
  const [user, traveler] = await Promise.all([getAppUserFromToken(), currentTraveler()]);
  const nav = dict.nav;
  const account = user && !(traveler && user.role === "USER")
    ? { label: { es: "Mi cuenta", en: "My account", pt: "Minha conta" }[locale],
        href: !user.isActive ? "/acceso-pendiente" : user.role === "USER" ? "/perfil" : getDefaultPathForRole(user.role) }
    : traveler
      ? { label: { es: "Mis viajes", en: "My trips", pt: "Minhas viagens" }[locale], href: "/mis-viajes" }
      : { label: { es: "Entrar", en: "Sign in", pt: "Entrar" }[locale], href: "/login" };
  const links = [
    { label: nav.home, href: "/" },
    { label: nav.transfers, href: "/reservar" },
    { label: nav.services, href: "/#servicios" },
    { label: nav.destinations, href: "/#destinos" },
    { label: nav.groups, href: "/#contacto" },
    { label: nav.about, href: "/#nosotros" },
    { label: nav.contact, href: "/#contacto" }
  ];

  return (
    <html lang={LOCALE_TAGS[locale]} className={display.variable} data-scroll-behavior="smooth">
      <body className={poppins.variable}>
        <header className="site-header">
          <nav className="site-nav">
            <Link className="brand-link" href={localizePath("/", locale)} id="inicio">
              <img className="brand-logo" src="/logo.webp" alt={dict.footer.logoAlt} />
              <span className="brand-kicker">{dict.footer.kicker}</span>
            </Link>
            <WeatherChip />
            <div className="nav-links">
              {links.map((link) => (
                <Link href={localizePath(link.href, locale)} prefetch={true} key={`${link.href}:${link.label}`}>
                  {link.label}
                </Link>
              ))}
            </div>
            <div className="nav-actions">
              <LanguageSwitcher label={dict.lang.label} switchTo={dict.lang.switchTo} />
              <Link className="nav-account" href={account.href}>{account.label}</Link>
              {/* El llamado a vender va siempre a la vista, en todas las páginas (11-dic). */}
              <Link className="nav-reservar" href={localizePath("/reservar", locale)} prefetch={true}>{dict.services.book}</Link>
              <MobileNav items={[...links.map((link) => ({ label: link.label, href: localizePath(link.href, locale) })), account]} labels={{ open: nav.menuOpen, close: nav.menuClose, menu: nav.menuLabel, whatsapp: "WhatsApp", language: dict.lang.label, switchTo: dict.lang.switchTo }} />
            </div>
          </nav>
        </header>
        <TemporalLocaleProvider locale={locale}>{children}</TemporalLocaleProvider>
        <SearchableSelects />
        <WebVitals />
        <Analytics />
      </body>
    </html>
  );
}
