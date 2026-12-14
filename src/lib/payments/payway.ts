import type { PaywayAmbiente } from "./online-config";

/**
 * Cliente mínimo de Payway (ex Decidir) para el **checkout alojado**: crear el link de pago y
 * consultar un pago. Sale de los SDK oficiales `payway-ar/sdk-node-ventaonline` y
 * `sdk-java-ventaonline` (constantes de endpoints, `CheckoutRequest`, `paymentInfo`), no de memoria.
 *
 * ⚠️ NO VERIFICADO CONTRA EL SANDBOX: los nombres de campos del aviso, si el checkout guarda nuestra
 * referencia como `site_transaction_id`, y la unidad del importe de `GET /payments/{id}` (acá: centavos,
 * como la API v2 de pagos). Hasta probarlo, un pago que no trae nuestra referencia NO confirma la
 * reserva: queda para revisar.
 */
export const PAYWAY_ENDPOINTS: Record<PaywayAmbiente, { checkout: string; pagos: string }> = {
  sandbox: {
    checkout: "https://developers.decidir.com/api/v1/checkout-payment-button",
    pagos: "https://developers.decidir.com/api/v2"
  },
  production: {
    checkout: "https://ventasonline.payway.com.ar/api/v1/checkout-payment-button",
    pagos: "https://ventasonline.payway.com.ar/api/v2"
  }
};

export type PedidoDeCheckout = {
  referencia: string;
  totalCents: number;
  moneda: string;
  descripcion: string;
  urlExito: string;
  urlCancelacion: string;
  urlAviso: string;
  siteId: string;
  publicKey: string;
  cuotas: number[];
  templateId: number | null;
  minutosDelLink: number;
};

/** El cuerpo de `POST {checkout}/link`, con los campos de `CheckoutRequest` del SDK oficial. */
export function cuerpoDelCheckout(pedido: PedidoDeCheckout) {
  const pesos = Math.round(pedido.totalCents) / 100;
  return {
    id: pedido.referencia,
    origin_platform: "araucana-web",
    payment_description: pedido.descripcion.slice(0, 120),
    currency: pedido.moneda.toUpperCase(),
    products: [{ id: 1, value: pesos, description: pedido.descripcion.slice(0, 120), quantity: 1 }],
    total_price: pesos,
    site: pedido.siteId,
    success_url: pedido.urlExito,
    redirect_url: pedido.urlExito,
    cancel_url: pedido.urlCancelacion,
    notifications_url: pedido.urlAviso,
    installments: pedido.cuotas,
    plan_gobierno: false,
    public_apikey: pedido.publicKey,
    life_time: String(pedido.minutosDelLink * 60),
    ...(pedido.templateId ? { template_id: pedido.templateId } : {})
  };
}

export type PagoConsultado = {
  id: string;
  /** Nuestra referencia, si Payway la devuelve. */
  referencia: string | null;
  estado: string;
  /** En centavos. */
  importeCents: number | null;
  moneda: string | null;
};

/** Lee la respuesta de `GET /payments/{id}` (o un ítem de `GET /payments`). */
export function leerPago(data: unknown): PagoConsultado | null {
  if (!data || typeof data !== "object") return null;
  const pago = data as Record<string, unknown>;
  const id = pago.id ?? pago.payment_id;
  if (id === undefined || id === null || id === "") return null;
  const importe = typeof pago.amount === "number" ? pago.amount : Number(pago.amount);
  return {
    id: String(id),
    referencia: typeof pago.site_transaction_id === "string" && pago.site_transaction_id ? pago.site_transaction_id : null,
    estado: String(pago.status ?? "").toLowerCase(),
    importeCents: Number.isFinite(importe) ? Math.round(importe) : null,
    moneda: typeof pago.currency === "string" ? pago.currency.toUpperCase() : null
  };
}

/** Del aviso de Payway sólo se toma qué pago mirar; su contenido nunca confirma nada. */
export function idDePagoDelAviso(cuerpo: unknown, query: URLSearchParams): string | null {
  const candidatos: unknown[] = [];
  if (cuerpo && typeof cuerpo === "object") {
    const objeto = cuerpo as Record<string, unknown>;
    candidatos.push(objeto.payment_id, objeto.paymentId, objeto.operation_id, objeto.id);
    if (objeto.data && typeof objeto.data === "object") candidatos.push((objeto.data as Record<string, unknown>).id);
  }
  candidatos.push(query.get("payment_id"), query.get("paymentId"));
  const encontrado = candidatos.find((valor) => (typeof valor === "string" || typeof valor === "number") && /^[\w-]{1,64}$/.test(String(valor)));
  return encontrado === undefined ? null : String(encontrado);
}

type Fetch = typeof fetch;

export class PaywayError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

async function leerJson(respuesta: Response) {
  const texto = await respuesta.text();
  try { return texto ? JSON.parse(texto) : null; } catch { return null; }
}

export async function crearLinkDePago(ambiente: PaywayAmbiente, privateKey: string, pedido: PedidoDeCheckout, fetcher: Fetch = fetch) {
  const respuesta = await fetcher(`${PAYWAY_ENDPOINTS[ambiente].checkout}/link`, {
    method: "POST",
    headers: { apikey: privateKey, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpoDelCheckout(pedido)),
    signal: AbortSignal.timeout(15_000)
  });
  const data = await leerJson(respuesta);
  const url = data && typeof data.payment_link === "string" ? data.payment_link : null;
  if (!respuesta.ok || !url || !/^https:\/\//.test(url)) {
    throw new PaywayError(`Payway no devolvió el link de pago (HTTP ${respuesta.status}).`, respuesta.status);
  }
  return { url, id: data.id !== undefined && data.id !== null ? String(data.id) : null };
}

export async function consultarPago(ambiente: PaywayAmbiente, privateKey: string, pagoId: string, fetcher: Fetch = fetch) {
  const respuesta = await fetcher(`${PAYWAY_ENDPOINTS[ambiente].pagos}/payments/${encodeURIComponent(pagoId)}`, {
    headers: { apikey: privateKey }, signal: AbortSignal.timeout(15_000)
  });
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new PaywayError(`Payway no respondió la consulta del pago (HTTP ${respuesta.status}).`, respuesta.status);
  return leerPago(await leerJson(respuesta));
}

/** Pagos con nuestra referencia (`siteOperationId`), para cuando el aviso no trae el id del pago. */
export async function buscarPagosPorReferencia(ambiente: PaywayAmbiente, privateKey: string, referencia: string, fetcher: Fetch = fetch) {
  const url = `${PAYWAY_ENDPOINTS[ambiente].pagos}/payments?${new URLSearchParams({ siteOperationId: referencia, pageSize: "10" })}`;
  const respuesta = await fetcher(url, { headers: { apikey: privateKey }, signal: AbortSignal.timeout(15_000) });
  if (!respuesta.ok) throw new PaywayError(`Payway no respondió la búsqueda de pagos (HTTP ${respuesta.status}).`, respuesta.status);
  const data = await leerJson(respuesta);
  const lista: unknown[] = Array.isArray(data?.results) ? data.results : Array.isArray(data) ? data : [];
  return lista.map(leerPago).filter((pago): pago is PagoConsultado => pago !== null);
}

export type Veredicto =
  | { tipo: "APROBADO"; pagoId: string }
  | { tipo: "RECHAZADO"; pagoId: string; estado: string }
  | { tipo: "PENDIENTE"; estado: string }
  | { tipo: "REVISAR"; pagoId: string; motivo: string };

/**
 * Qué hacer con un pago consultado a Payway. Aprueba sólo si está `approved`, trae NUESTRA referencia,
 * y el importe y la moneda coinciden exactos. Cualquier otra cosa aprobada queda para revisar a mano.
 */
export function veredictoDelPago(pago: PagoConsultado, esperado: { referencia: string; importeCents: number; moneda: string }): Veredicto {
  if (["rejected", "annulled", "refunded", "canceled", "cancelled"].includes(pago.estado)) {
    return { tipo: "RECHAZADO", pagoId: pago.id, estado: pago.estado };
  }
  if (pago.estado !== "approved") return { tipo: "PENDIENTE", estado: pago.estado || "desconocido" };
  if (pago.referencia !== esperado.referencia) {
    return { tipo: "REVISAR", pagoId: pago.id, motivo: pago.referencia ? `El pago trae otra referencia (${pago.referencia}).` : "El pago no trae nuestra referencia." };
  }
  if (pago.importeCents !== esperado.importeCents) {
    return { tipo: "REVISAR", pagoId: pago.id, motivo: `El importe no coincide (${pago.importeCents ?? "?"} contra ${esperado.importeCents} centavos).` };
  }
  // Sin moneda no se aprueba: el importe viene en centavos y 4.500.050 de otra moneda se ve igual.
  if (!pago.moneda) {
    return { tipo: "REVISAR", pagoId: pago.id, motivo: "El pago no trae la moneda." };
  }
  if (pago.moneda !== esperado.moneda.toUpperCase()) {
    return { tipo: "REVISAR", pagoId: pago.id, motivo: `La moneda no coincide (${pago.moneda}).` };
  }
  return { tipo: "APROBADO", pagoId: pago.id };
}
