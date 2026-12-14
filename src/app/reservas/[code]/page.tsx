import { ParadasDeLaReserva } from "./paradas-de-la-reserva";
import { isPaihuenReservation, paihuenPickupTime } from "@/lib/airport/paihuen";
import { DISABILITY_DOCUMENT_PROVIDER } from "@/lib/booking/disability-fare";
import { aceptaComprobantePendiente } from "@/lib/payments/receipt-policy";
import { AIRPORT_PICKUP_COPY, airportPickupStart } from "@/lib/airport/pickup-start";
import { formatDateTime, formatPrice, paymentLabel, statusBadge, statusHeading, statusCopy, statusTone, placesLabel } from "./presentation";
import { requireReservationAccess } from "@/lib/booking/access";
import { AuthorizationError } from "@/lib/auth/service";
import { getManualBankDetails } from "@/lib/payments/manual-bank-details";
import { siteOrigin } from "@/lib/site-origin";
import { notFound } from "next/navigation";
import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { getReservationByCode } from "@/lib/booking/repository";
import { locationMapUrl } from "@/lib/booking/map-locations";
import { formatShortCode } from "@/lib/booking/codes";
import { comprobanteDe, comprobantePath } from "@/lib/booking/comprobante";
import { ManualPaymentPanel } from "./manual-payment-panel";
import { PagoOnline } from "./pago-online";
import { after } from "next/server";
import { cobroOnlineDisponible, reconciliarCobro, ultimoCobroDeLaReserva } from "@/lib/payments/online-checkout";
import { pagoOnlineConfig } from "@/lib/payments/online-config";
import { avisarReservasConfirmadas } from "@/lib/notifications/envios";
import { WHATSAPP_OFICINA } from "@/lib/notifications/contenido";
import { prisma } from "@/lib/db/prisma";

/** Al volver de Payway: consulta el último cobro de la reserva y, si se acreditó, manda los avisos. */
async function revisarCobroAlVolver(code: string) {
  try {
    const reserva = await prisma.reservation.findUnique({ where: { code }, select: { id: true } });
    const cobro = reserva ? await ultimoCobroDeLaReserva(reserva.id) : null;
    if (!cobro || cobro.status !== "CREATED") return;
    const resultado = await reconciliarCobro(cobro.reference);
    if (resultado.confirmadas.length) {
      const origen = pagoOnlineConfig()?.origenPublico ?? await siteOrigin();
      after(() => avisarReservasConfirmadas(resultado.confirmadas, origen));
    }
  } catch (error) {
    console.error(JSON.stringify({ evento: "pago_online_vuelta_fallida", error: error instanceof Error ? error.message : "desconocido" }));
  }
}
import { BoletoCard } from "./boleto-card";
import "./reserva.css";

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export const dynamic = "force-dynamic";

type ReservationConfirmationPageProps = {
  params: Promise<{
    code: string;
  }>;
  /** `pagar=1`: recién reservada, arranca el pago online. `pago=volvio|cancelado`: vuelve de Payway. */
  searchParams?: Promise<{ pagar?: string; pago?: string }>;
};

export default async function ReservationConfirmationPage({ params, searchParams }: ReservationConfirmationPageProps) {
  const { code } = await params;
  const query = await searchParams;
  const vuelta = query?.pago === "volvio" ? "volvio" : query?.pago === "cancelado" ? "cancelado" : null;
  try {
    await requireReservationAccess(code.toUpperCase());
  } catch (error) {
    if (!(error instanceof AuthorizationError)) throw error;
    return <main className="page-shell section"><h1>Reserva privada</h1><p>Para consultar una reserva anterior, contactá al equipo de Araucana con tu código.</p><a href="/soporte">Contactar al equipo</a></main>;
  }
  // Volvió de Payway: antes de mostrar la reserva se le pregunta a Payway cómo quedó el cobro.
  if (vuelta === "volvio") await revisarCobroAlVolver(code.toUpperCase());
  const reservation = await getReservationByCode(code.toUpperCase());

  if (!reservation) {
    return notFound();
  }
  const cobroOnline = reservation.status === "PENDING_PAYMENT" ? await cobroOnlineDisponible(reservation.code) : null;
  // Payway cobró pero la reserva no se confirmó sola (cambió algo mientras pagaba): que no vuelva a pagar.
  const pagoEnRevision = reservation.status !== "CONFIRMED" && (await ultimoCobroDeLaReserva(reservation.id))?.status === "REVIEW";

  const passengerName = `${reservation.passenger.firstName} ${reservation.passenger.lastName}`;
  const disabilityFare = reservation.payment?.provider === DISABILITY_DOCUMENT_PROVIDER;
  const isChapelco = reservation.bookingMode === "CHAPELCO";
  const airport = reservation.airportDetails;
  const pickup = airport ?? reservation.chapelcoDetails;
  const pickupMapUrl = pickup?.pickupLatitude != null && pickup.pickupLongitude != null
    ? locationMapUrl([pickup.pickupLatitude, pickup.pickupLongitude])
    : null;
  const retiroPaihuen = airport?.direction === "DEPARTURE" && isPaihuenReservation(airport);
  const pickupStart = airport?.flight && reservation.status !== "CANCELLED"
    ? paihuenPickupTime(airportPickupStart({ ...airport.flight, direction: airport.direction }), retiroPaihuen)
    : null;
  const comprobante = comprobanteDe(reservation.bookingMode);
  const comprobanteHref = comprobantePath(reservation.code, comprobante);

  const departureLabel = isChapelco && reservation.chapelcoDetails
    ? `${formatDateTime(reservation.chapelcoDetails.serviceDate)} · ${reservation.chapelcoDetails.ascentSlot}`
    : formatDateTime(reservation.schedule.departureAt);
  // El título del traslado sale del sentido del vuelo: la ruta guardada es una sola para ida y vuelta,
  // así que «Aeropuerto Chapelco - San Martín» podía quedar al revés para quien se va.
  const salidaRegular = reservation.boardingStop ? `Salida de ${reservation.route.from}` : "Salida";
  const tripTitle = airport
    ? airport.direction === "ARRIVAL" ? "Traslado desde el Aeropuerto Chapelco" : "Traslado al Aeropuerto Chapelco"
    : `${reservation.boardingStop ?? reservation.route.from} → ${reservation.dropoffStop ?? reservation.route.to}`;
  const showPaymentPanel = Boolean(reservation.payment && aceptaComprobantePendiente(reservation.status, reservation.payment.provider, Boolean(reservation.offlineConfirmedAt)) && ["PENDING", "REJECTED"].includes(reservation.payment.status))
    // Con un pago online en revisión no se ofrece transferir: ya pagó.
    && !pagoEnRevision;
  const receiptRejected = showPaymentPanel && reservation.payment?.status === "REJECTED";
  const paymentText = disabilityFare ? "Sin cargo" : paymentLabel(reservation.payment?.status);
  const paymentTone = disabilityFare || reservation.payment?.status === "APPROVED" ? "ok" : reservation.payment?.status === "REJECTED" ? "grave" : "atencion";
  const [headingMain, headingRest] = statusHeading(reservation.status).split(" · ");
  const boletos = reservation.serviceTickets ?? (reservation.serviceTicket ? [reservation.serviceTicket] : []);
  const ticketPendingNote = !boletos.length && !airport && !isChapelco && reservation.status !== "CANCELLED";

  return (
    <>
      <main className="page-shell section reserva-pasajero">
        {/* Antes: «Reserva recibida» dos veces (arriba en chico y enorme abajo), el estado del pago en
            inglés («Pending») y una tarjeta de ticket casi vacía con «QR payload». Ahora: estado,
            código, lo esencial y qué sigue, arriba; el detalle en dos tarjetas. */}
        <section className="plain-card rp-hero">
          <div className="rp-hero-main">
            <p className="rp-hero-top">
              <span className="eyebrow">Tu reserva</span>
              {/* El título dice «Reserva recibida» y la etiqueta de color el resto, sin repetirlo. */}
              {headingRest ? <span className="pill pill-estado" data-tono={statusTone(reservation.status)}>{statusBadge(reservation.status)}</span> : null}
            </p>
            <h1 className="section-title rp-title">{headingMain}</h1>
            <p className="lead rp-lead">{statusCopy(reservation.status)}</p>
            <dl className="rp-facts">
              <div><dt>{airport ? "Vuelo" : isChapelco ? "Fecha" : salidaRegular}</dt><dd>{departureLabel}</dd></div>
              <div><dt>{isChapelco ? "Cupo" : "Lugares"}</dt><dd>{placesLabel(reservation.passengerCount)}</dd></div>
              <div><dt>Total</dt><dd>{formatPrice(reservation.totalCents, reservation.currency)}</dd></div>
            </dl>
            {showPaymentPanel && !cobroOnline ? (
              <a className="button rp-hero-cta" href="#pago">{disabilityFare ? "Subir el comprobante" : receiptRejected ? "Enviar un comprobante nuevo" : "Ver cómo pagar"}</a>
            ) : null}
          </div>
          <div className="ticket-code rp-code">
            <span>Código de reserva</span>
            <strong>{formatShortCode(reservation.shortCode)}</strong>
            <Link href="/mis-viajes" className="table-link">Ver mis viajes</Link>
            <span className="ticket-code-note">Usalo si nos escribís por tu reserva.</span>
            <span className="ticket-code-note rp-link-code">Código del link privado: {reservation.code}</span>
          </div>
        </section>

        {pagoEnRevision ? (
          <section className="plain-card rp-pago-online" role="status">
            <p className="eyebrow">Recibimos tu pago</p>
            <h2 className="route-title">La oficina lo está revisando</h2>
            <p className="muted">Payway nos confirmó el pago, pero la reserva cambió mientras pagabas y necesita una revisión antes de quedar confirmada. No vuelvas a pagar: te escribimos, o consultanos por WhatsApp al {WHATSAPP_OFICINA} con el código {formatShortCode(reservation.shortCode)}.</p>
          </section>
        ) : null}

        {cobroOnline ? (
          <PagoOnline code={reservation.code} total={formatPrice(cobroOnline.totalCents, cobroOnline.moneda)} reservas={cobroOnline.reservas}
            autoStart={query?.pagar === "1"} vuelta={vuelta} />
        ) : null}

        {/* El boleto va a lo ancho: es el comprobante que el pasajero muestra en el viaje. */}
        {boletos.length ? (
          <section className="plain-card rp-boleto">
            {boletos.map((boleto) => (
              <BoletoCard
                key={boleto.displayNumber}
                reservation={reservation}
                ticket={boleto}
                passenger={reservation.passengers?.[boleto.passengerIndex] ?? null}
              />
            ))}
            <div className="form-actions">
              <Link className="ghost-button" href={`/reservas/${reservation.code}/boleto`}>
                {boletos.length > 1 ? "Ver mis boletos para imprimir" : "Ver mi boleto para imprimir"}
              </Link>
            </div>
          </section>
        ) : null}

        {comprobante === "voucher" ? (
          <section className="plain-card voucher-cta rp-voucher">
            <div>
              <p className="eyebrow">Voucher</p>
              <p>Tu comprobante para presentar en el viaje, con las políticas de cancelación. Podés mostrarlo desde el celular o imprimirlo.</p>
            </div>
            <div className="form-actions">
              <Link className="button" href={comprobanteHref}>Ver mi voucher</Link>
            </div>
          </section>
        ) : null}

        <section className="rp-layout">
          <div className="plain-card rp-card">
            <p className="eyebrow">Tu viaje</p>
            <h2 className="route-title">{tripTitle}</h2>
            <dl className="rp-list">
              {airport ? (
                <div>
                  <dt>Vuelo</dt>
                  <dd>{airport.flightNumber} · {airport.direction === "ARRIVAL" ? "llega a Chapelco (CPC)" : "sale de Chapelco (CPC)"}</dd>
                </div>
              ) : null}
              <div>
                <dt>{airport?.flight?.estimatedAt ? "Horario estimado del vuelo" : airport ? "Horario del vuelo" : isChapelco ? "Fecha" : salidaRegular}</dt>
                <dd>{departureLabel}</dd>
              </div>
              {!airport && !isChapelco && <div>
                <dt>Paradas en el mapa</dt>
                <dd>
                  <ParadasDeLaReserva reservation={reservation} />
                </dd>
              </div>}
              {airport && (airport.pickupAddress || pickupMapUrl) ? (
                <div>
                  <dt>{airport.direction === "ARRIVAL" ? "Dirección de destino" : "Dirección de búsqueda"}</dt>
                  {airport.pickupAddress ? <dd>{airport.pickupAddress}</dd> : null}
                  {pickupMapUrl ? <dd><a className="ghost-button rp-map" href={pickupMapUrl} target="_blank" rel="noreferrer">Ver punto en el mapa</a></dd> : null}
                </div>
              ) : null}
              {isChapelco && reservation.chapelcoDetails ? (
                <div>
                  <dt>Búsqueda</dt>
                  <dd>{reservation.chapelcoDetails.pickupName} · {reservation.chapelcoDetails.pickupAddress}</dd>
                  {pickupMapUrl && <dd><a className="ghost-button rp-map" href={pickupMapUrl} target="_blank" rel="noreferrer">Ver punto en el mapa</a></dd>}
                </div>
              ) : null}
              {isChapelco && reservation.chapelcoDetails?.pickupNotes ? (
                <div>
                  <dt>Observaciones</dt>
                  <dd>{reservation.chapelcoDetails.pickupNotes}</dd>
                </div>
              ) : null}
              {/* «Regreso: Segun ruta» no decía nada en un traslado al aeropuerto; ahí no se muestra. */}
              {!airport ? (
                <div>
                  <dt>{reservation.roundTripPartner ? "Ida y vuelta" : "Regreso"}</dt>
                  <dd>{reservation.roundTripPartner
                    ? <Link href={`/reservas/${reservation.roundTripPartner.code}`}>Ver el otro tramo · {formatShortCode(reservation.roundTripPartner.shortCode)}</Link>
                    : isChapelco ? "Incluido desde las 17:00" : "Según la ruta"}</dd>
                </div>
              ) : null}
            </dl>
            {pickupStart ? (
              <div className="rp-pickup">
                <span>{airport?.flight?.pickupStartOverrideAt ? "Inicio de recorrida" : "Inicio estimado de recorrida"}</span>
                <strong>{formatDateTime(pickupStart)}</strong>
                <p>{retiroPaihuen ? "Te buscamos en Paihuén, la primera parada del recorrido." : AIRPORT_PICKUP_COPY}</p>
              </div>
            ) : null}
          </div>

          <div className="plain-card rp-card">
            <p className="eyebrow">{isChapelco ? "Responsable y pago" : "Pasajeros y pago"}</p>
            <h2 className="route-title">{passengerName}</h2>
            <dl className="rp-list">
              <div>
                <dt>Documento</dt>
                <dd>{reservation.passenger.documentType} {reservation.passenger.documentId}</dd>
              </div>
              {reservation.passenger.email ? (
                <div><dt>Email</dt><dd className="rp-break">{reservation.passenger.email}</dd></div>
              ) : null}
              <div>
                <dt>{isChapelco ? "Cupo" : "Lugares"}</dt>
                <dd>{placesLabel(reservation.passengerCount)}</dd>
              </div>
              {reservation.halfFareCount ? (
                <div><dt>Menores con media tarifa</dt><dd>{reservation.halfFareCount}</dd></div>
              ) : null}
              {reservation.freeFareCount ? (
                <div><dt>Menores de 4 sin cargo</dt><dd>{reservation.freeFareCount}</dd></div>
              ) : null}
              {airport?.sportsLuggageCount ? (
                <div><dt>Equipaje deportivo</dt><dd>{airport.sportsLuggageCount} {airport.sportsLuggageCount === 1 ? "bulto" : "bultos"} · {formatPrice(airport.sportsLuggageCount * (airport.sportsLuggageUnitCents ?? 0), reservation.currency)}</dd></div>
              ) : null}
              {airport?.paihuenUnitCents ? <div><dt>Adicional Paihuén</dt><dd>{formatPrice(airport.paihuenUnitCents * reservation.passengerCount, reservation.currency)}</dd></div> : null}
              {airport?.paihuenFareCents ? <div><dt>Tarifa final Paihuén por persona</dt><dd>{formatPrice(airport.paihuenFareCents, reservation.currency)}</dd></div> : null}
              {airport?.zoneExtraCents ? (
                <div><dt>Recargo por zona</dt><dd>{formatPrice(airport.zoneExtraCents, reservation.currency)}</dd></div>
              ) : null}
              <div>
                <dt>Estado de pago</dt>
                <dd><span className="pill pill-estado" data-tono={paymentTone}>{paymentText}</span></dd>
              </div>
            </dl>
            <div className="rp-total">
              <span>Total</span>
              <strong>{formatPrice(reservation.totalCents, reservation.currency)}</strong>
            </div>
            {ticketPendingNote ? <p className="muted rp-note">El ticket se emite cuando se confirma el pago.</p> : null}
          </div>
        </section>

        {/* El ticket sólo aparece cuando existe; el contenido técnico del QR queda plegado. */}
        {reservation.ticket ? (
          <section className="plain-card rp-ticket">
            <div>
              <p className="eyebrow">Ticket</p>
              <h2 className="route-title">{reservation.ticket.code}</h2>
            </div>
            <details className="qr-payload">
              <summary>Datos del ticket para el control</summary>
              <code>{reservation.ticket.qrPayload}</code>
            </details>
          </section>
        ) : null}

        {receiptRejected ? <p className="page-shell error" role="status">El comprobante fue rechazado. Revisá los datos del pago y enviá un comprobante nuevo, o contactá al equipo de Araucana.</p> : null}
        {disabilityFare && reservation.payment?.status === "REJECTED" && <p className="page-shell error" role="status">No pudimos aprobar el comprobante. Podés subir uno nuevo para que administración lo revise.</p>}
        {showPaymentPanel && reservation.payment ? (
          <div id="pago" className="rp-pago">
            <ManualPaymentPanel
              reservationCode={reservation.code}
              disabilityDocument={disabilityFare}
              total={formatPrice(reservation.totalCents, reservation.currency)}
              shortCode={formatShortCode(reservation.shortCode)}
              rejected={reservation.payment.status === "REJECTED"}
              bankDetails={disabilityFare ? null : getManualBankDetails(process.env, reservation.currency)}
              receiptUploadEnabled={Boolean(process.env.BLOB_READ_WRITE_TOKEN)}
              existingReceipt={{
                fileName: reservation.payment.receiptFileName ?? null,
                uploadedAt: reservation.payment.receiptUploadedAt ?? null
              }}
            />
          </div>
        ) : null}
      </main>
      <SiteFooter />
    </>
  );
}
