import type { MetadataRoute } from "next";
import { LOCALES } from "@/i18n/config";
import { SITE_ORIGIN } from "@/lib/public/site-origin";

const personalPaths = [
  "/mis-viajes", "/reservas/", "/voucher/", "/orden/", "/planilla/", "/planilla-excursion/",
  "/agencias/widget/", "/pago-de-prueba/"
];

export default function robots(): MetadataRoute.Robots {
  return {
    // Una regla común evita que los agentes específicos pierdan las exclusiones.
    rules: {
      userAgent: "*",
      // El resto es público por defecto. Evitamos Allow: / para lectores que usan la primera coincidencia.
      disallow: [
        "/admin", "/api/", "/chofer", "/perfil", "/login", "/registro", "/acceso-pendiente",
        "/inicializar-admin", "/app/", "/app$", ...personalPaths,
        ...LOCALES.flatMap(locale => personalPaths.map(path => "/" + locale + path))
      ]
    },
    sitemap: SITE_ORIGIN + "/sitemap.xml"
  };
}
