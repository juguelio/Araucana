import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/lib/public/site-origin";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/chofer", "/perfil"] },
    sitemap: SITE_ORIGIN + "/sitemap.xml"
  };
}
