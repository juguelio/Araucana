import type { Metadata } from "next";
import { LOCALES, LOCALE_TAGS, localizePath, type Locale } from "@/i18n/config";
import { SITE_ORIGIN } from "./site-origin";

export const airportPath = "/traslados-aeropuerto-chapelco";

export function translations(path: string) {
  return Object.fromEntries(LOCALES.map(locale => [LOCALE_TAGS[locale], SITE_ORIGIN + localizePath(path, locale)]));
}

export function commercialMetadata(path: string, locale: Locale, heading: string, description: string,
  image = "/home/portada-ruta.webp", translated = true): Metadata {
  const title = heading + " | La Araucana";
  const url = SITE_ORIGIN + localizePath(path, locale);
  return {
    title, description,
    alternates: { canonical: url, languages: translated ? translations(path) : undefined },
    openGraph: { title, description, url, locale: LOCALE_TAGS[locale], images: [SITE_ORIGIN + image] }
  };
}

export const agency = {
  "@context": "https://schema.org", "@type": "TravelAgency", "@id": SITE_ORIGIN + "/#agencia",
  name: "La Araucana", url: SITE_ORIGIN + "/", logo: SITE_ORIGIN + "/logo.webp",
  image: SITE_ORIGIN + "/home/portada-ruta.webp", telephone: "+542972420285", email: "info@araucana.com.ar",
  address: {
    "@type": "PostalAddress", streetAddress: "Mariano Moreno 829", postalCode: "8370",
    addressLocality: "San Martín de los Andes", addressRegion: "Neuquén", addressCountry: "AR"
  },
  openingHours: "Mo-Su 08:30-21:00",
  sameAs: ["https://www.instagram.com/viajesaraucana/"]
};

export const officeWhatsApp = "https://wa.me/5492944649049";

export function service(path: string, name: string, description: string, places: string[]) {
  const url = SITE_ORIGIN + path;
  return {
    "@type": "Service", "@id": url + "#servicio", url, name, description,
    provider: { "@id": agency["@id"] },
    areaServed: places.map(place => ({ "@type": "Place", name: place }))
  };
}
