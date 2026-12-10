import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // libheif carga su decodificador WASM desde Node, fuera del bundle de Turbopack.
  serverExternalPackages: ["heic-decode"],
  async redirects() {
    return [
      // El listado de planillas se eliminó: la planilla se genera desde la reserva del pasajero.
      // Los bookmarks y links viejos a /admin/planillas no tienen que morir en un 404.
      {
        source: "/admin/planillas",
        destination: "/admin/reservas?notice=La%20planilla%20se%20genera%20desde%20la%20reserva%20del%20pasajero",
        permanent: false
      }
    ];
  },
  async headers() {
    return [
      { source: "/:lang(es|en|pt)?/agencias/widget/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      // Videos e imágenes de /public: sin esto el navegador revalida cada archivo en cada visita.
      // Un día de caché + revalidación en segundo plano; si se reemplaza un archivo, conviene nombre nuevo.
      { source: "/:file(.*\\.(?:mp4|webp|png|jpe?g|svg|ico))", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
      { source: "/reservas/:code", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/:lang(es|en|pt)?/voucher/viaje-especial/:token", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Cache-Control", value: "private, no-store" }] },
      { source: "/planilla/:token", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/api/v1/reservations/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "private, no-store" }] }
    ];
  },
  experimental: {
    // El canal de depuración de React usa el WebSocket de next dev, inaccesible en pruebas sin red.
    ...(process.env.ARAUCANA_E2E_RUNNER === "1" ? { reactDebugChannel: false } : {}),
    serverActions: {
      bodySizeLimit: "12mb"
    },
    // El upgrade de Next lo corre un agente: sin esto el CLI frena el build pidiendo confirmación.
    agentUpgrade: "security"
  },
  turbopack: {
    root: projectRoot
  }
};

export default nextConfig;
