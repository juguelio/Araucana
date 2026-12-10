// Sólo se guardan la página anónima, su mapa de rutas y recursos públicos de Next.
const PAGE = "/admin/operacion-local";
const ROUTES = "/admin-offline-routes.json";
const CACHE = "araucana-admin-shell-v2";
const NAVIGATION_TIMEOUT = 2200;
const GATEWAY_ERRORS = new Set([502, 503, 504]);
let warmedAt = 0;
let mappedRoutes;
let warming;

async function prepareShell() {
  const cache = await caches.open(CACHE);
  const [response, routes] = await Promise.all([
    fetch(PAGE, { credentials: "omit", cache: "reload" }),
    fetch(ROUTES, { credentials: "omit", cache: "reload" })
  ]);
  if (!routes.ok || !response.ok || response.redirected || !response.headers.get("content-type")?.includes("text/html")) {
    throw new Error("No se pudo preparar el panel.");
  }
  const html = await response.clone().text();
  const assets = [...new Set(Array.from(html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g),
    match => match[1].replaceAll("&amp;", "&")))];
  if (!assets.length) throw new Error("Faltan recursos del panel.");
  const routesJson = await routes.clone().json();
  await cache.addAll(assets);
  await Promise.all([cache.put(ROUTES, routes), cache.put(PAGE, response)]);
  mappedRoutes = routesJson;
  warmedAt = Date.now();
}

async function localDestination(url) {
  if (!mappedRoutes) {
    const response = await caches.match(ROUTES, { cacheName: CACHE });
    mappedRoutes = response ? await response.json() : {};
  }
  const key = url.pathname.replace(/\/$/, "");
  if (!Object.hasOwn(mappedRoutes, key)) return null;
  const local = new URL(PAGE, url.origin);
  local.hash = mappedRoutes[key];
  return local;
}

async function loadNavigation(request, url) {
  const shell = await caches.match(PAGE, { cacheName: CACHE });
  if (url.pathname === PAGE) return shell ?? fetch(request);
  const local = shell ? await localDestination(url) : null;
  if (!local) return fetch(request);
  // El panel habitual sigue siendo la primera respuesta. Si la red no alcanza para abrirlo,
  // se abre la copia de esa sección y se cancela la espera del documento.
  try {
    const response = await fetch(request, { signal: AbortSignal.timeout(NAVIGATION_TIMEOUT) });
    if (!GATEWAY_ERRORS.has(response.status)) return response;
  } catch {
    // La navegación desde la copia es independiente de la conectividad.
  }
  return Response.redirect(local);
}

self.addEventListener("install", event => {
  event.waitUntil(prepareShell().then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("message", event => {
  if (event.data !== "prepare" || Date.now() - warmedAt < 300_000) return;
  warming ??= prepareShell().catch(() => {}).finally(() => { warming = undefined; });
  event.waitUntil(warming);
});
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && (url.pathname === "/admin" || url.pathname.startsWith("/admin/"))) {
    event.respondWith(loadNavigation(request, url));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })());
  }
});
