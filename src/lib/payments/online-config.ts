/**
 * Configuración del pago online de la web. Todo sale de variables de entorno y está **apagado por
 * defecto**: sin `ONLINE_PAYMENT_PROVIDER`, las reservas web siguen como hoy (pendientes de pago, con
 * transferencia y comprobante).
 *
 * - `ONLINE_PAYMENT_PROVIDER=PAYWAY`: checkout alojado de Payway. Necesita `PAYWAY_ENV`
 *   (`sandbox` | `production`), `PAYWAY_PUBLIC_KEY`, `PAYWAY_PRIVATE_KEY` y `PAYWAY_SITE_ID`.
 *   Opcionales: `PAYWAY_TEMPLATE_ID`, `PAYWAY_INSTALLMENTS` (p. ej. «1» o «1,3,6»).
 * - `ONLINE_PAYMENT_PROVIDER=PRUEBA`: un Payway falso, para probar el circuito completo en local sin
 *   credenciales. **Nunca** se acepta en el deploy de producción de Vercel.
 * - `PUBLIC_SITE_URL`: origen público (https://…) para las URLs de vuelta y de aviso.
 * - `ONLINE_PAYMENT_LINK_MINUTES`: cuánto dura el link de pago (por defecto 30).
 */
export type PaywayAmbiente = "sandbox" | "production";

export type PagoOnlineConfig =
  | { proveedor: "PAYWAY"; ambiente: PaywayAmbiente; publicKey: string; privateKey: string; siteId: string;
      templateId: number | null; cuotas: number[]; minutosDelLink: number; origenPublico: string | null }
  | { proveedor: "PRUEBA"; minutosDelLink: number; origenPublico: string | null };

type Env = Record<string, string | undefined>;

function minutos(valor: string | undefined) {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= 5 && numero <= 24 * 60 ? numero : 30;
}

function origen(valor: string | undefined) {
  const limpio = valor?.trim().replace(/\/+$/, "");
  return limpio && /^https?:\/\/[^\s/]+$/.test(limpio) ? limpio : null;
}

/** Cuotas que se ofrecen: «1,3,6» → [1, 3, 6]. Sin dato o inválido: un solo pago. */
export function leerCuotas(valor: string | undefined) {
  const cuotas = (valor ?? "").split(",").map((parte) => Number(parte.trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= 24);
  return cuotas.length ? [...new Set(cuotas)].sort((a, b) => a - b) : [1];
}

/**
 * La configuración vigente, o `null` si el pago online está apagado o le falta un dato. Un dato faltante
 * no rompe la web: se loguea y la reserva sigue por el camino manual.
 */
export function pagoOnlineConfig(env: Env = process.env): PagoOnlineConfig | null {
  const proveedor = env.ONLINE_PAYMENT_PROVIDER?.trim().toUpperCase();
  const minutosDelLink = minutos(env.ONLINE_PAYMENT_LINK_MINUTES);
  const origenPublico = origen(env.PUBLIC_SITE_URL);
  if (proveedor === "PRUEBA") {
    // El Payway falso no puede quedar prendido donde pagan pasajeros de verdad.
    if (env.VERCEL_ENV === "production") return null;
    return { proveedor: "PRUEBA", minutosDelLink, origenPublico };
  }
  if (proveedor !== "PAYWAY") return null;
  const ambiente = env.PAYWAY_ENV === "production" ? "production" : env.PAYWAY_ENV === "sandbox" ? "sandbox" : null;
  const publicKey = env.PAYWAY_PUBLIC_KEY?.trim(), privateKey = env.PAYWAY_PRIVATE_KEY?.trim(), siteId = env.PAYWAY_SITE_ID?.trim();
  if (!ambiente || !publicKey || !privateKey || !siteId) return null;
  const templateId = Number(env.PAYWAY_TEMPLATE_ID);
  return {
    proveedor: "PAYWAY", ambiente, publicKey, privateKey, siteId,
    templateId: Number.isInteger(templateId) && templateId > 0 ? templateId : null,
    cuotas: leerCuotas(env.PAYWAY_INSTALLMENTS), minutosDelLink, origenPublico
  };
}

export function pagoOnlineHabilitado(env: Env = process.env) {
  return pagoOnlineConfig(env) !== null;
}
