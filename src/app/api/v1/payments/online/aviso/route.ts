import { after, NextResponse } from "next/server";
import { cuposDeAvisoDePago, limitarPedido } from "@/lib/api/rate-limit";
import { idDePagoDelAviso } from "@/lib/payments/payway";
import { reconciliarCobro } from "@/lib/payments/online-checkout";
import { pagoOnlineConfig } from "@/lib/payments/online-config";
import { avisarReservasConfirmadas } from "@/lib/notifications/envios";
import { originFromHeaders } from "@/lib/site-origin";

/**
 * Aviso de pago de Payway (`notifications_url`). No se confía en lo que trae: sólo se toma nuestra
 * referencia (`?ref=`) y, si viene, el id del pago, y se le vuelve a preguntar a Payway. Responde 200
 * rápido para que Payway no reintente de más; si la base falla de verdad, sale 500 y Payway reintenta
 * más tarde (confirmar es idempotente).
 */
async function recibir(request: Request) {
  const rafaga = await limitarPedido(request, cuposDeAvisoDePago);
  if (rafaga) return rafaga;
  const url = new URL(request.url);
  const referencia = url.searchParams.get("ref")?.trim() ?? "";
  if (!/^[A-Z0-9-]{4,40}$/.test(referencia)) return NextResponse.json({ ok: true });
  let cuerpo: unknown = null;
  if (request.method === "POST") {
    const texto = await request.text().catch(() => "");
    try { cuerpo = texto ? JSON.parse(texto) : null; } catch { cuerpo = Object.fromEntries(new URLSearchParams(texto)); }
  }
  const pagoId = idDePagoDelAviso(cuerpo, url.searchParams);
  const config = pagoOnlineConfig();
  const origen = config?.origenPublico ?? originFromHeaders(request.headers);
  const resultado = await reconciliarCobro(referencia, { pagoId });
  if (resultado.confirmadas.length) after(() => avisarReservasConfirmadas(resultado.confirmadas, origen));
  return NextResponse.json({ ok: true });
}

export const POST = recibir;
export const GET = recibir;
