/**
 * Qué dice el aviso de «reserva confirmada», por email y por WhatsApp. Puro: recibe un resumen de la
 * reserva y devuelve el texto. Así se prueba sin mandar nada.
 */
export type ResumenDeReserva = {
  nombre: string;
  codigoCorto: string;
  /** Link privado a la reserva (absoluto). */
  link: string;
  /** «Traslado al Aeropuerto Chapelco», «San Martín de los Andes → Bariloche». */
  viaje: string;
  /** Fecha y hora en Argentina, ya escrita: «miércoles 10 de diciembre, 14:30». */
  cuando: string;
  /** Vuelo, en un traslado al aeropuerto. */
  vuelo: string | null;
  /** Dirección de búsqueda o destino, en un traslado al aeropuerto. */
  direccion: string | null;
  lugares: number;
  total: string;
  /** Comprobante (voucher o boleto) para mostrar en el viaje. */
  linkComprobante: string;
};

export const WHATSAPP_OFICINA = "+54 9 2944 649049";

export function cuandoEnArgentina(fecha: Date) {
  const texto = new Intl.DateTimeFormat("es-AR", {
    weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    timeZone: "America/Argentina/Buenos_Aires"
  }).format(fecha);
  return texto.replace(/ a las /, ", ").replace(/,\s*(\d{2}:\d{2})$/, ", $1");
}

const escapar = (texto: string) => texto.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function emailReservaConfirmada(r: ResumenDeReserva) {
  const filas: [string, string][] = [
    ["Viaje", r.viaje],
    ["Cuándo", r.cuando],
    ...(r.vuelo ? [["Vuelo", r.vuelo] as [string, string]] : []),
    ...(r.direccion ? [["Dirección", r.direccion] as [string, string]] : []),
    ["Lugares", String(r.lugares)],
    ["Pagado", r.total]
  ];
  const asunto = `Reserva ${r.codigoCorto} confirmada · Araucana Viajes`;
  const texto = [
    `Hola ${r.nombre},`,
    "",
    `Tu reserva ${r.codigoCorto} está confirmada y pagada.`,
    "",
    ...filas.map(([etiqueta, valor]) => `${etiqueta}: ${valor}`),
    "",
    `Tu comprobante para el viaje: ${r.linkComprobante}`,
    `Ver tu reserva: ${r.link}`,
    "",
    `¿Algo cambió? Escribinos por WhatsApp al ${WHATSAPP_OFICINA} con tu código ${r.codigoCorto}.`,
    "",
    "Araucana Viajes · San Martín de los Andes"
  ].join("\n");
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#F4F0E8;font-family:Arial,Helvetica,sans-serif;color:#1B2B26">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F0E8;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFDF8;border:1px solid #DED6C7;border-radius:16px">
<tr><td style="padding:28px 28px 8px">
<p style="margin:0;font-size:12px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;color:#2F5B4D">Reserva confirmada</p>
<h1 style="margin:8px 0 4px;font-size:24px;line-height:1.2">Hola ${escapar(r.nombre)}, ¡tu viaje está confirmado!</h1>
<p style="margin:0;font-size:28px;font-weight:bold;letter-spacing:1px;color:#2F5B4D">${escapar(r.codigoCorto)}</p>
</td></tr>
<tr><td style="padding:12px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.4">
${filas.map(([etiqueta, valor]) => `<tr><td style="padding:6px 0;color:#5C6A64;width:110px;vertical-align:top">${escapar(etiqueta)}</td><td style="padding:6px 0;font-weight:bold">${escapar(valor)}</td></tr>`).join("\n")}
</table></td></tr>
<tr><td style="padding:12px 28px 4px">
<a href="${escapar(r.linkComprobante)}" style="display:inline-block;background:#2F5B4D;color:#FFFFFF;text-decoration:none;font-weight:bold;padding:14px 20px;border-radius:12px">Ver mi comprobante</a>
<p style="margin:12px 0 0;font-size:14px"><a href="${escapar(r.link)}" style="color:#2F5B4D">Ver los datos de mi reserva</a></p>
</td></tr>
<tr><td style="padding:16px 28px 28px;font-size:13px;line-height:1.5;color:#5C6A64">
¿Algo cambió? Escribinos por WhatsApp al ${WHATSAPP_OFICINA} con tu código ${escapar(r.codigoCorto)}.<br>Araucana Viajes · San Martín de los Andes
</td></tr></table></td></tr></table></body></html>`;
  return { asunto, texto, html };
}

/**
 * Variables de la plantilla de WhatsApp «reserva confirmada», en este orden (Meta exige el orden fijo):
 * {{1}} nombre · {{2}} código · {{3}} viaje · {{4}} cuándo · {{5}} lugares · {{6}} link del comprobante.
 * Meta no acepta saltos de línea, tabulaciones ni más de 4 espacios seguidos en una variable.
 */
export function parametrosWhatsApp(r: ResumenDeReserva) {
  const limpio = (texto: string) => texto.replace(/[\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 300);
  const viaje = r.vuelo ? `${r.viaje} (vuelo ${r.vuelo})` : r.viaje;
  return [r.nombre, r.codigoCorto, viaje, r.cuando, String(r.lugares), r.linkComprobante].map(limpio);
}

/** Texto de la plantilla para cargar en Meta (categoría Utilidad, español de Argentina). */
export const PLANTILLA_WHATSAPP_SUGERIDA = `Hola {{1}} 👋
Tu reserva {{2}} con Araucana Viajes está confirmada y pagada.

🚐 {{3}}
🕒 {{4}}
👥 Lugares: {{5}}

Tu comprobante para el viaje: {{6}}
Si algo cambia, escribinos al ${WHATSAPP_OFICINA} (este número sólo manda avisos).`;
