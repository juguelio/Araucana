import type { MetadataRoute } from "next";
import { LOCALES, LOCALE_TAGS, localizePath } from "@/i18n/config";
import { SITE_ORIGIN } from "@/lib/public/site-origin";

export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["/", "/reservar", "/excursiones"].flatMap((path) => {
    const languages = Object.fromEntries(
      LOCALES.map((locale) => [LOCALE_TAGS[locale], SITE_ORIGIN + localizePath(path, locale)])
    );
    return Object.values(languages).map((url) => ({ url, alternates: { languages } }));
  });

  return [
    ...pages,
    ...["/cruce-a-chile", "/soporte", "/privacidad", "/terminos"].map((path) => ({ url: SITE_ORIGIN + path }))
  ];
}
