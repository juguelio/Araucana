import { permanentRedirect } from "next/navigation";
import { localizePath } from "@/i18n/config";
import { getI18n } from "@/i18n/server";

/**
 * `/rutas` pasó a llamarse `/reservar` («Reservá tu viaje»): es donde se reserva el aeropuerto y el
 * transporte público y se pide el viaje especial. Los links viejos (home, WhatsApp, Google) llegan
 * igual, con la misma pestaña y el mismo viaje elegido. Las fichas `/rutas/<ruta>` siguen acá.
 */
export default async function RutasPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item);
  }
  const { locale } = await getI18n();
  permanentRedirect(localizePath(`/reservar${query.size ? `?${query}` : ""}`, locale));
}
