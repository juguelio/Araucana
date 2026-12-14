import { prisma } from "@/lib/db/prisma";
import { getReservationByCode } from "@/lib/booking/repository";
import { formatShortCode } from "@/lib/booking/codes";
import { comprobanteDe, comprobantePath } from "@/lib/booking/comprobante";
import { whatsappDigitos } from "@/lib/airport/route-order";
import { cuandoEnArgentina, emailReservaConfirmada, parametrosWhatsApp, type ResumenDeReserva } from "./contenido";

/**
 * Avisos al pasajero cuando su reserva queda confirmada: un email (Resend) y un WhatsApp (Cloud API de
 * Meta, con plantilla aprobada). Los dos están **apagados por defecto** y nunca deciden nada: la reserva
 * ya está confirmada en la base cuando se mandan. Cada aviso se anota en `NotificationDelivery` con una
 * clave única (canal + tipo + reserva), así un aviso de Payway repetido o un doble clic no manda dos veces.
 *
 * Email: `EMAIL_ENABLED=true`, `RESEND_API_KEY`, `EMAIL_FROM` («Araucana Viajes <reservas@dominio>»),
 * opcional `EMAIL_OPERATOR_BCC` (copia oculta a la oficina, separadas por coma).
 * WhatsApp: `WHATSAPP_ENABLED=true`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TOKEN`,
 * `WHATSAPP_TEMPLATE_CONFIRMADA`, `WHATSAPP_TEMPLATE_APPROVED=true` (recién cuando Meta la muestre activa),
 * opcionales `WHATSAPP_TEMPLATE_LANG` (es_AR) y `WHATSAPP_API_VERSION`.
 */
export const TIPO_CONFIRMADA = "RESERVA_CONFIRMADA";
export type Canal = "EMAIL" | "WHATSAPP";

type Env = Record<string, string | undefined>;

export function configEmail(env: Env = process.env) {
  const apiKey = env.RESEND_API_KEY?.trim(), from = env.EMAIL_FROM?.trim();
  if (env.EMAIL_ENABLED !== "true" || !apiKey || !from) return null;
  const bcc = (env.EMAIL_OPERATOR_BCC ?? "").split(",").map((mail) => mail.trim()).filter((mail) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail));
  return { apiKey, from, bcc };
}

export function configWhatsApp(env: Env = process.env) {
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID?.trim(), token = env.WHATSAPP_TOKEN?.trim(), plantilla = env.WHATSAPP_TEMPLATE_CONFIRMADA?.trim();
  // Sin plantilla aprobada por Meta, un mensaje iniciado por la empresa no llega: no se intenta.
  if (env.WHATSAPP_ENABLED !== "true" || env.WHATSAPP_TEMPLATE_APPROVED !== "true" || !phoneId || !token || !plantilla) return null;
  const version = /^v\d+\.\d+$/.test(env.WHATSAPP_API_VERSION ?? "") ? env.WHATSAPP_API_VERSION! : "v22.0";
  return { phoneId, token, plantilla, idioma: env.WHATSAPP_TEMPLATE_LANG?.trim() || "es_AR", version };
}

export function claveDelAviso(canal: Canal, tipo: string, reservationId: string) {
  return `${canal}:${tipo}:${reservationId}`;
}

type Fetch = typeof fetch;

async function mandarEmail(config: NonNullable<ReturnType<typeof configEmail>>, para: string, r: ResumenDeReserva, clave: string, fetcher: Fetch) {
  const { asunto, html, texto } = emailReservaConfirmada(r);
  const respuesta = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": clave },
    body: JSON.stringify({ from: config.from, to: [para], ...(config.bcc.length ? { bcc: config.bcc } : {}), subject: asunto, html, text: texto }),
    signal: AbortSignal.timeout(15_000)
  });
  const data = await respuesta.json().catch(() => null) as { id?: string; message?: string } | null;
  if (!respuesta.ok) throw new Error(`Resend HTTP ${respuesta.status}${data?.message ? `: ${data.message}` : ""}`);
  return data?.id ?? null;
}

async function mandarWhatsApp(config: NonNullable<ReturnType<typeof configWhatsApp>>, para: string, r: ResumenDeReserva, fetcher: Fetch) {
  const respuesta = await fetcher(`https://graph.facebook.com/${config.version}/${config.phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", to: para, type: "template",
      template: { name: config.plantilla, language: { code: config.idioma },
        components: [{ type: "body", parameters: parametrosWhatsApp(r).map((text) => ({ type: "text", text })) }] }
    }),
    signal: AbortSignal.timeout(15_000)
  });
  const data = await respuesta.json().catch(() => null) as { messages?: { id?: string }[]; error?: { message?: string } } | null;
  if (!respuesta.ok) throw new Error(`WhatsApp HTTP ${respuesta.status}${data?.error?.message ? `: ${data.error.message}` : ""}`);
  return data?.messages?.[0]?.id ?? null;
}

/** El resumen que necesitan los dos canales, armado desde la reserva. */
export async function resumenDeReserva(code: string, origen: string): Promise<{ resumen: ResumenDeReserva; email: string | null; telefono: string | null; reservationId: string } | null> {
  const reserva = await getReservationByCode(code);
  if (!reserva) return null;
  const aeropuerto = reserva.airportDetails;
  const viaje = aeropuerto
    ? aeropuerto.direction === "ARRIVAL" ? "Traslado desde el Aeropuerto Chapelco" : "Traslado al Aeropuerto Chapelco"
    : `${reserva.boardingStop ?? reserva.route.from} → ${reserva.dropoffStop ?? reserva.route.to}`;
  const fecha = aeropuerto?.flight?.scheduledAt ?? reserva.schedule.departureAt;
  const total = new Intl.NumberFormat("es-AR", { style: "currency", currency: reserva.currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(reserva.totalCents / 100);
  return {
    reservationId: reserva.id,
    email: reserva.passenger.email?.trim() || null,
    telefono: reserva.passenger.phone ? whatsappDigitos(reserva.passenger.phone) : null,
    resumen: {
      nombre: reserva.passenger.firstName.trim() || "pasajero",
      codigoCorto: formatShortCode(reserva.shortCode),
      link: `${origen}/reservas/${reserva.code}`,
      linkComprobante: `${origen}${comprobantePath(reserva.code, comprobanteDe(reserva.bookingMode))}`,
      viaje,
      cuando: cuandoEnArgentina(new Date(fecha)),
      vuelo: aeropuerto?.flightNumber ?? null,
      direccion: aeropuerto?.pickupAddress ?? null,
      lugares: reserva.passengerCount,
      total
    }
  };
}

export type ResultadoDelAviso = { canal: Canal; estado: "SENT" | "FAILED" | "SKIPPED" | "YA_ESTABA"; detalle?: string };

/**
 * Manda (una sola vez) los avisos de «reserva confirmada». Con `reintentar`, vuelve a probar los que
 * fallaron o se saltearon (el botón «Reenviar» del panel); los que salieron bien no se repiten.
 */
export async function avisarReservaConfirmada(code: string, origen: string, opciones: { reintentar?: boolean; env?: Env; fetcher?: Fetch } = {}): Promise<ResultadoDelAviso[]> {
  const datos = await resumenDeReserva(code, origen);
  if (!datos) return [];
  const env = opciones.env ?? process.env;
  const fetcher = opciones.fetcher ?? fetch;
  const canales: { canal: Canal; destinatario: string | null; activo: boolean; mandar: (clave: string) => Promise<string | null> }[] = [
    { canal: "EMAIL", destinatario: datos.email, activo: configEmail(env) !== null,
      mandar: (clave) => mandarEmail(configEmail(env)!, datos.email!, datos.resumen, clave, fetcher) },
    { canal: "WHATSAPP", destinatario: datos.telefono, activo: configWhatsApp(env) !== null,
      mandar: () => mandarWhatsApp(configWhatsApp(env)!, datos.telefono!, datos.resumen, fetcher) }
  ];
  const resultados: ResultadoDelAviso[] = [];
  for (const { canal, destinatario, activo, mandar } of canales) {
    const clave = claveDelAviso(canal, TIPO_CONFIRMADA, datos.reservationId);
    const previo = await prisma.notificationDelivery.findUnique({ where: { key: clave } });
    if (previo && (previo.status === "SENT" || !opciones.reintentar)) { resultados.push({ canal, estado: "YA_ESTABA" }); continue; }
    const salteo = !activo ? "Canal apagado (falta configurar o habilitar)." : !destinatario ? (canal === "EMAIL" ? "La reserva no tiene email." : "La reserva no tiene un teléfono válido.") : null;
    // Primero se reserva la clave: si otro proceso la tomó en el mismo instante, éste no manda.
    let filaId: string;
    if (previo) {
      filaId = previo.id;
      await prisma.notificationDelivery.update({ where: { id: previo.id }, data: { attempts: { increment: 1 }, recipient: destinatario, status: salteo ? "SKIPPED" : "SENDING", error: salteo } });
    } else {
      try {
        filaId = (await prisma.notificationDelivery.create({ data: { key: clave, reservationId: datos.reservationId, channel: canal, kind: TIPO_CONFIRMADA, recipient: destinatario, status: salteo ? "SKIPPED" : "SENDING", error: salteo } })).id;
      } catch {
        resultados.push({ canal, estado: "YA_ESTABA" });
        continue;
      }
    }
    if (salteo) { resultados.push({ canal, estado: "SKIPPED", detalle: salteo }); continue; }
    try {
      const providerId = await mandar(clave);
      await prisma.notificationDelivery.update({ where: { id: filaId }, data: { status: "SENT", providerId, error: null } });
      resultados.push({ canal, estado: "SENT" });
    } catch (error) {
      const detalle = error instanceof Error ? error.message.slice(0, 300) : "Error desconocido";
      await prisma.notificationDelivery.update({ where: { id: filaId }, data: { status: "FAILED", error: detalle } });
      console.error(JSON.stringify({ evento: "aviso_fallido", canal, reserva: code.slice(0, 6), error: detalle }));
      resultados.push({ canal, estado: "FAILED", detalle });
    }
  }
  return resultados;
}

/** Para varias reservas confirmadas juntas (ida y vuelta). Nunca tira: un aviso no rompe un pago. */
export async function avisarReservasConfirmadas(reservationIds: string[], origen: string) {
  if (!reservationIds.length) return;
  try {
    const reservas = await prisma.reservation.findMany({ where: { id: { in: reservationIds } }, select: { code: true } });
    for (const { code } of reservas) await avisarReservaConfirmada(code, origen);
  } catch (error) {
    console.error(JSON.stringify({ evento: "avisos_fallidos", error: error instanceof Error ? error.message : "desconocido" }));
  }
}
