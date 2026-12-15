import type { MetadataRoute } from "next";
import { listPublicRoutes } from "@/lib/booking/repository";
import { listPublicExcursions } from "@/lib/excursions/repository";
import { airportPath, translations } from "@/lib/public/seo";
import { SITE_ORIGIN } from "@/lib/public/site-origin";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [routes, excursions] = await Promise.all([listPublicRoutes(), listPublicExcursions()]);
  const paths = ["/", "/reservar", airportPath, "/excursiones", "/soporte", "/cruce-a-chile", ...excursions.map(item => "/excursiones/" + item.id)];
  const pages = paths.flatMap(path => {
    const languages = translations(path);
    return Object.values(languages).map(url => ({ url, alternates: { languages } }));
  });
  const spanish = ["/privacidad", "/terminos", ...routes.map(route => "/rutas/" + route.slug)];
  return [...pages, ...spanish.map(path => ({ url: SITE_ORIGIN + path }))];
}
