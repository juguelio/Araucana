import { NextResponse, type NextRequest } from "next/server";
import { OFFLINE_ADMIN_PATH } from "@/lib/admin-offline/session";
import { DEFAULT_LOCALE, LOCALE_HEADER, PATH_HEADER, isLocale, isPrivatePath } from "@/i18n/config";
import { PORTADA_CLASICA, portadaElegida } from "@/lib/public/portada";

/**
 * Inglés y portugués viven en `/en/...` y `/pt/...` pero se sirven con la misma
 * página: se saca el prefijo y se reescribe. El idioma viaja en un header interno
 * que leen el layout y los componentes de servidor. Español queda sin prefijo.
 *
 * La home además puede servir la portada anterior (11-dic): con `PUBLIC_PORTADA=clasica`, o con
 * `?portada=nueva|clasica` para comparar, «/» se reescribe a `/portada-clasica`. Ninguna otra ruta
 * cambia. Se decide acá y no dentro de la página para que el interruptor funcione sin tocar código,
 * y para que la portada anterior viva en su propio archivo.
 */
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname === OFFLINE_ADMIN_PATH) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set(PATH_HEADER, pathname);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }
  if (isPrivatePath(pathname)) return NextResponse.next();

  const [first, ...rest] = pathname.split("/").filter(Boolean);
  const conPrefijo = isLocale(first);
  const headers = new Headers(request.headers);
  headers.set(LOCALE_HEADER, conPrefijo ? first : DEFAULT_LOCALE);
  headers.set(PATH_HEADER, (conPrefijo ? (rest.length ? `/${rest.join("/")}` : "/") : pathname) + search);

  const clasica = portadaElegida(pathname, search) === "clasica";
  const destino = clasica ? PORTADA_CLASICA : conPrefijo ? (rest.length ? `/${rest.join("/")}` : "/") : null;
  if (!destino) return NextResponse.next({ request: { headers } });

  const url = request.nextUrl.clone();
  url.pathname = destino;
  return NextResponse.rewrite(url, { request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\.(?:webp|png|jpg|jpeg|gif|svg|ico|mp4|webm|txt|xml|json|css|js|woff2?)$).*)"]
};
