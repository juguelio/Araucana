import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { guestActor, recordAudit } from "@/lib/audit/record";
import { formatShortCode } from "@/lib/booking/codes";
import { pagoOnlineConfig, type PagoOnlineConfig } from "./online-config";
import { buscarPagosPorReferencia, consultarPago, crearLinkDePago, veredictoDelPago, type PagoConsultado, type Veredicto } from "./payway";

/**
 * Cobro online de una reserva web con el checkout alojado de Payway.
 *
 * 1. `iniciarPagoOnline(code)`: arma un cobro por lo que falta pagar (la reserva, o las dos de una ida y
 *    vuelta), le pide a Payway el link y devuelve la URL para mandar al pasajero.
 * 2. Payway avisa (`/api/v1/payments/online/aviso`) y el pasajero vuelve a `/reservas/<code>?pago=volvio`.
 *    Los dos llaman a `reconciliarCobro(referencia)`, que **le vuelve a preguntar a Payway**: el aviso y la
 *    URL de vuelta nunca confirman nada por sí solos.
 * 3. Si el pago está aprobado, con nuestra referencia y el importe exacto, las reservas pasan a CONFIRMED
 *    en una transacción, una sola vez. Lo demás (aprobado con otro importe, reserva cancelada en el medio)
 *    queda en REVIEW para que lo mire la oficina.
 *
 * Las reservas siguen naciendo con el pago MANUAL pendiente: la transferencia con comprobante sigue
 * funcionando igual, y el proveedor pasa a PAYWAY recién cuando se acredita el cobro online.
 */
export class PagoOnlineError extends Error {
  constructor(message: string, readonly code: "APAGADO" | "NADA_QUE_PAGAR" | "PROVEEDOR" | "NO_ENCONTRADO") {
    super(message);
  }
}

const proveedoresPendientes = ["MANUAL", "PAYWAY", "PRUEBA"];

/** Lo que se paga junto: la reserva y, si es ida y vuelta, la otra pata, mientras sigan pendientes. */
async function reservasPorPagar(code: string) {
  const reserva = await prisma.reservation.findUnique({ where: { code }, select: { id: true, roundTripId: true } });
  if (!reserva) throw new PagoOnlineError("No encontramos la reserva.", "NO_ENCONTRADO");
  const reservas = await prisma.reservation.findMany({
    where: reserva.roundTripId ? { roundTripId: reserva.roundTripId } : { id: reserva.id },
    select: {
      id: true, code: true, shortCode: true, status: true, currency: true,
      route: { select: { from: true, to: true } },
      payment: { select: { id: true, status: true, provider: true, amountCents: true, currency: true, receiptBlobPathname: true } }
    },
    orderBy: { createdAt: "asc" }
  });
  // Si Payway ya cobró algo de este grupo (acreditado o para revisar), no se ofrece pagar otra vez: lo
  // resuelve la oficina. Evita el doble cobro cuando un pago quedó en revisión.
  const yaCobrado = await prisma.onlineCheckout.count({ where: { reservationIds: { hasSome: reservas.map((item) => item.id) }, status: { in: ["APPROVED", "REVIEW"] } } });
  if (yaCobrado) return [];
  return reservas.filter((item) => item.status === "PENDING_PAYMENT" && item.payment && item.payment.status === "PENDING"
    // Si ya mandó un comprobante de transferencia, ese pago lo revisa la oficina: no se cobra dos veces.
    && !item.payment.receiptBlobPathname && proveedoresPendientes.includes(item.payment.provider));
}

export function referenciaNueva(shortCode: string) {
  const base = shortCode.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 12) || "AR";
  return `${base}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function iniciarPagoOnline(code: string, origen: string, config: PagoOnlineConfig | null = pagoOnlineConfig()) {
  if (!config) throw new PagoOnlineError("El pago online no está habilitado.", "APAGADO");
  const reservas = await reservasPorPagar(code);
  if (!reservas.length) throw new PagoOnlineError("Esta reserva ya no tiene nada para pagar online.", "NADA_QUE_PAGAR");
  const ids = reservas.map((item) => item.id).sort();
  const totalCents = reservas.reduce((suma, item) => suma + item.payment!.amountCents, 0);
  const moneda = reservas[0].payment!.currency || reservas[0].currency;
  if (totalCents <= 0 || reservas.some((item) => (item.payment!.currency || item.currency) !== moneda)) {
    throw new PagoOnlineError("Esta reserva no se puede pagar online. Escribinos y lo resolvemos.", "NADA_QUE_PAGAR");
  }

  // Un link vigente para las mismas reservas y el mismo importe se reusa: doble clic, recarga, volver atrás.
  //
  // El «reusar o crear» va bajo un lock por reserva. Sin eso, dos pedidos simultáneos leían «no hay link»
  // y cada uno creaba su `OnlineCheckout`: dos links válidos por el total y el pasajero podía pagar dos
  // veces. Se toma el lock ordenado por id (siempre el mismo orden) para no deadlockear una ida y vuelta.
  const { cobro, reusado } = await prisma.$transaction(async (tx) => {
    // `$executeRaw` y no `$queryRaw`: la función devuelve `void` y Prisma no puede deserializarlo.
    for (const id of ids) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;

    // Otra pestaña pudo cobrar mientras tanto: con un cobro acreditado o en revisión no se genera otro.
    const yaCobrado = await tx.onlineCheckout.count({ where: { reservationIds: { hasSome: ids }, status: { in: ["APPROVED", "REVIEW"] } } });
    if (yaCobrado) throw new PagoOnlineError("Esta reserva ya no tiene nada para pagar online.", "NADA_QUE_PAGAR");

    const vigente = await tx.onlineCheckout.findFirst({
      where: { status: "CREATED", provider: config.proveedor, amountCents: totalCents, checkoutUrl: { not: null },
        expiresAt: { gt: new Date(Date.now() + 2 * 60_000) }, reservationIds: { hasEvery: ids } },
      orderBy: { createdAt: "desc" }
    });
    if (vigente?.checkoutUrl && vigente.reservationIds.length === ids.length) return { cobro: vigente, reusado: true as const };

    const creado = await tx.onlineCheckout.create({
      data: { reference: referenciaNueva(reservas[0].shortCode), provider: config.proveedor, amountCents: totalCents, currency: moneda,
        reservationIds: ids, expiresAt: new Date(Date.now() + config.minutosDelLink * 60_000) }
    });
    await tx.payment.updateMany({ where: { id: { in: reservas.map((item) => item.payment!.id) } }, data: { onlineCheckoutId: creado.id } });
    return { cobro: creado, reusado: false as const };
  });

  const referencia = cobro.reference;
  if (reusado && cobro.checkoutUrl) return { url: cobro.checkoutUrl, referencia };

  const origenPublico = config.origenPublico ?? origen;
  try {
    let url: string, providerCheckoutId: string | null = null;
    if (config.proveedor === "PRUEBA") {
      url = `${origenPublico}/pago-de-prueba/${encodeURIComponent(referencia)}`;
    } else {
      const tramos = reservas.map((item) => item.route ? `${item.route.from} → ${item.route.to}` : "traslado").join(" + ");
      const link = await crearLinkDePago(config.ambiente, config.privateKey, {
        referencia, totalCents, moneda, siteId: config.siteId, publicKey: config.publicKey, cuotas: config.cuotas,
        templateId: config.templateId, minutosDelLink: config.minutosDelLink,
        descripcion: `Araucana ${formatShortCode(reservas[0].shortCode)} · ${tramos}`,
        urlExito: `${origenPublico}/reservas/${code}?pago=volvio`,
        urlCancelacion: `${origenPublico}/reservas/${code}?pago=cancelado`,
        urlAviso: `${origenPublico}/api/v1/payments/online/aviso?ref=${encodeURIComponent(referencia)}`
      });
      url = link.url;
      providerCheckoutId = link.id;
    }
    await prisma.onlineCheckout.update({ where: { id: cobro.id }, data: { checkoutUrl: url, providerCheckoutId } });
    return { url, referencia };
  } catch (error) {
    await prisma.onlineCheckout.update({ where: { id: cobro.id }, data: { status: "FAILED", lastProviderStatus: error instanceof Error ? error.message.slice(0, 300) : "error" } });
    console.error(JSON.stringify({ evento: "pago_online_link_fallido", referencia, error: error instanceof Error ? error.message : "desconocido" }));
    throw new PagoOnlineError("Payway no está respondiendo. Probá de nuevo en unos minutos o pagá por transferencia.", "PROVEEDOR");
  }
}

/** El Payway falso guarda en `lastProviderStatus` lo que eligió quien prueba («approved» o «rejected»). */
function pagoDePrueba(checkout: { reference: string; amountCents: number; currency: string; lastProviderStatus: string | null }): PagoConsultado {
  return { id: `prueba-${checkout.reference}`, referencia: checkout.reference, estado: checkout.lastProviderStatus ?? "pending",
    importeCents: checkout.amountCents, moneda: checkout.currency };
}

export type ResultadoDelCobro = { estado: "APPROVED" | "REVIEW" | "REJECTED" | "PENDIENTE" | "DESCONOCIDO"; confirmadas: string[] };

/**
 * Le pregunta al proveedor cómo está el cobro y actúa. Seguro de llamar muchas veces: una vez aprobado
 * no vuelve a consultar, y entre consultas espera unos segundos.
 */
export async function reconciliarCobro(referencia: string, opciones: { pagoId?: string | null; config?: PagoOnlineConfig | null; ahora?: Date } = {}): Promise<ResultadoDelCobro> {
  const config = opciones.config === undefined ? pagoOnlineConfig() : opciones.config;
  const ahora = opciones.ahora ?? new Date();
  const checkout = await prisma.onlineCheckout.findUnique({ where: { reference: referencia } });
  if (!checkout) return { estado: "DESCONOCIDO", confirmadas: [] };
  if (checkout.status === "APPROVED" || checkout.status === "REVIEW") return { estado: checkout.status, confirmadas: [] };
  if (!config || config.proveedor !== checkout.provider) return { estado: "DESCONOCIDO", confirmadas: [] };
  if (!opciones.pagoId && checkout.lastCheckedAt && +ahora - +checkout.lastCheckedAt < 5_000) return { estado: "PENDIENTE", confirmadas: [] };

  let pagos: PagoConsultado[];
  try {
    if (config.proveedor === "PRUEBA") pagos = [pagoDePrueba(checkout)];
    else if (opciones.pagoId) pagos = [await consultarPago(config.ambiente, config.privateKey, opciones.pagoId)].filter((pago): pago is PagoConsultado => pago !== null);
    else pagos = await buscarPagosPorReferencia(config.ambiente, config.privateKey, referencia);
  } catch (error) {
    console.error(JSON.stringify({ evento: "pago_online_consulta_fallida", referencia, error: error instanceof Error ? error.message : "desconocido" }));
    return { estado: "PENDIENTE", confirmadas: [] };
  }

  const esperado = { referencia, importeCents: checkout.amountCents, moneda: checkout.currency };
  const veredictos = pagos.map((pago) => veredictoDelPago(pago, esperado));
  const aprobado = veredictos.find((v): v is Extract<Veredicto, { tipo: "APROBADO" }> => v.tipo === "APROBADO");
  const revisar = veredictos.find((v): v is Extract<Veredicto, { tipo: "REVISAR" }> => v.tipo === "REVISAR");
  const rechazado = veredictos.find((v): v is Extract<Veredicto, { tipo: "RECHAZADO" }> => v.tipo === "RECHAZADO");
  const ultimo = aprobado ? "approved" : revisar ? "approved-review" : rechazado ? rechazado.estado : (veredictos[0] as { estado?: string } | undefined)?.estado ?? "sin-pago";
  await prisma.onlineCheckout.update({ where: { id: checkout.id }, data: { lastCheckedAt: ahora, ...(config.proveedor === "PAYWAY" ? { lastProviderStatus: ultimo } : {}) } });

  if (aprobado) return confirmarCobro(checkout.id, aprobado.pagoId, null);
  if (revisar) return confirmarCobro(checkout.id, revisar.pagoId, revisar.motivo);
  // Un rechazo no cierra el cobro: en la página de Payway el pasajero puede probar con otra tarjeta.
  return { estado: rechazado ? "REJECTED" : "PENDIENTE", confirmadas: [] };
}

/**
 * Confirma las reservas del cobro, una sola vez. Con `motivoParaRevisar`, o si alguna reserva ya no está
 * pendiente (la cancelaron mientras pagaba), el cobro queda en REVIEW y la reserva no cambia sola.
 */
/**
 * `Serializable` puede abortar una transacción que choca con otra (P2034). Sin reintento, el aviso de
 * Payway recibiría un 500 por una carrera de dos confirmaciones simultáneas; confirmar es idempotente,
 * así que reintentarla es seguro. Cualquier otro error sube tal cual.
 */
export async function reintentarSiChoca<T>(accion: () => Promise<T>, intentos = 3): Promise<T> {
  for (let intento = 1; ; intento++) {
    try {
      return await accion();
    } catch (error) {
      if (intento >= intentos || (error as { code?: string } | null)?.code !== "P2034") throw error;
      await new Promise((seguir) => setTimeout(seguir, 25 * intento));
    }
  }
}

async function confirmarCobro(checkoutId: string, pagoId: string, motivoParaRevisar: string | null): Promise<ResultadoDelCobro> {
  return reintentarSiChoca(() => confirmarCobroUnaVez(checkoutId, pagoId, motivoParaRevisar));
}

async function confirmarCobroUnaVez(checkoutId: string, pagoId: string, motivoParaRevisar: string | null): Promise<ResultadoDelCobro> {
  return prisma.$transaction(async (tx) => {
    const checkout = await tx.onlineCheckout.findUnique({ where: { id: checkoutId } });
    if (!checkout) return { estado: "DESCONOCIDO" as const, confirmadas: [] };
    if (checkout.status === "APPROVED" || checkout.status === "REVIEW") return { estado: checkout.status, confirmadas: [] };
    const reservas = await tx.reservation.findMany({
      where: { id: { in: checkout.reservationIds } },
      select: { id: true, code: true, shortCode: true, status: true, payment: { select: { status: true, amountCents: true } } }
    });
    const pendientes = reservas.filter((item) => item.status === "PENDING_PAYMENT" && item.payment?.status === "PENDING");
    const sumaPendiente = pendientes.reduce((suma, item) => suma + (item.payment?.amountCents ?? 0), 0);
    const motivo = motivoParaRevisar
      ?? (pendientes.length !== checkout.reservationIds.length ? "Alguna reserva del cobro ya no estaba pendiente de pago (cancelada o pagada por otro medio)." : null)
      ?? (sumaPendiente !== checkout.amountCents ? "El total de las reservas cambió desde que se generó el link de pago." : null);
    const ahora = new Date();
    const operacion = `${checkout.provider === "PRUEBA" ? "Payway de prueba" : "Payway"}, operación ${pagoId}`;

    if (motivo) {
      await tx.onlineCheckout.update({ where: { id: checkout.id }, data: { status: "REVIEW", providerPaymentId: pagoId, approvedAt: ahora } });
      for (const reserva of reservas) {
        await recordAudit(tx, { actor: guestActor, action: "UPDATE", entity: "RESERVATION", entityId: reserva.id, entityLabel: reserva.code,
          summary: `Pago online para revisar (${operacion}, referencia ${checkout.reference}): ${motivo}` });
      }
      console.error(JSON.stringify({ evento: "pago_online_para_revisar", referencia: checkout.reference, motivo }));
      return { estado: "REVIEW" as const, confirmadas: [] };
    }

    for (const reserva of pendientes) {
      await tx.payment.update({ where: { reservationId: reserva.id }, data: {
        status: "APPROVED", approvedAt: ahora, provider: checkout.provider, method: "Tarjeta", externalRef: pagoId, onlineCheckoutId: checkout.id
      } });
      await tx.reservation.update({ where: { id: reserva.id }, data: { status: "CONFIRMED" } });
      await recordAudit(tx, { actor: guestActor, action: "PAYMENT_APPROVED", entity: "RESERVATION", entityId: reserva.id, entityLabel: reserva.code,
        summary: `${formatShortCode(reserva.shortCode)}: pago online acreditado (${operacion}, referencia ${checkout.reference}).`,
        changes: { status: { before: "PENDING_PAYMENT", after: "CONFIRMED" }, "payment.status": { before: "PENDING", after: "APPROVED" } } });
    }
    await tx.onlineCheckout.update({ where: { id: checkout.id }, data: { status: "APPROVED", providerPaymentId: pagoId, approvedAt: ahora } });
    return { estado: "APPROVED" as const, confirmadas: pendientes.map((item) => item.id) };
  }, { isolationLevel: "Serializable" });
}

/** Para la página de la reserva: el último cobro online de esta reserva, si hay. */
export async function ultimoCobroDeLaReserva(reservationId: string) {
  return prisma.onlineCheckout.findFirst({ where: { reservationIds: { has: reservationId } }, orderBy: { createdAt: "desc" } });
}

/** Sólo para el Payway falso: lo que eligió quien prueba. */
export async function marcarPagoDePrueba(referencia: string, estado: "approved" | "rejected") {
  const config = pagoOnlineConfig();
  if (config?.proveedor !== "PRUEBA") throw new PagoOnlineError("El pago de prueba no está habilitado.", "APAGADO");
  const checkout = await prisma.onlineCheckout.findUnique({ where: { reference: referencia } });
  if (!checkout || checkout.provider !== "PRUEBA") throw new PagoOnlineError("No encontramos ese cobro.", "NO_ENCONTRADO");
  await prisma.onlineCheckout.update({ where: { id: checkout.id }, data: { lastProviderStatus: estado } });
  return checkout;
}

/** Lo que la página de la reserva muestra antes de pagar: cuánto, y cuántas reservas incluye. `null`: nada para pagar online. */
export async function cobroOnlineDisponible(code: string) {
  if (!pagoOnlineConfig()) return null;
  try {
    const reservas = await reservasPorPagar(code);
    if (!reservas.length) return null;
    return {
      totalCents: reservas.reduce((suma, item) => suma + item.payment!.amountCents, 0),
      moneda: reservas[0].payment!.currency || reservas[0].currency,
      reservas: reservas.length
    };
  } catch {
    return null;
  }
}

/** El código de la primera reserva del cobro: a dónde vuelve el pasajero. */
export async function codigoDelCobro(referencia: string) {
  const checkout = await prisma.onlineCheckout.findUnique({ where: { reference: referencia }, select: { reservationIds: true } });
  if (!checkout?.reservationIds.length) return null;
  const reserva = await prisma.reservation.findFirst({ where: { id: { in: checkout.reservationIds } }, orderBy: { createdAt: "asc" }, select: { code: true } });
  return reserva?.code ?? null;
}
