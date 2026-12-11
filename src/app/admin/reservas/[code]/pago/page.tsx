import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { getCurrentReservationsUserOrRedirect } from "@/lib/auth/admin";
import { canRegisterManualPayment } from "@/lib/booking/admin-price";
import { findAirportPaymentReservations } from "@/lib/booking/airport-payment";
import { formatShortCode } from "@/lib/booking/codes";
import { BookingError, getAdminReservationByCode } from "@/lib/booking/repository";
import { volverACobros } from "../../notices";
import { RegistrarPagoForm } from "../registrar-pago-form";
import { registerAirportPaymentAction } from "./actions";
import { AirportPaymentForm } from "./airport-payment-form";
import styles from "./payment.module.css";

type PaymentItem = {
  shortCode: string;
  totalCents: number;
  passenger: { firstName: string; lastName: string };
  airportDetails?: { flightNumber: string } | null;
};

function PaymentSummary({ items, currency, registered = false, removalHref }: {
  items: PaymentItem[];
  currency: string;
  registered?: boolean;
  removalHref?: (shortCode: string) => string;
}) {
  const money = new Intl.NumberFormat("es-AR", { style: "currency", currency });
  const total = items.reduce((sum, item) => sum + item.totalCents, 0);
  return (
    <section className={styles.summary} aria-labelledby="payment-summary-heading">
      <h2 id="payment-summary-heading">Resumen del pago</h2>
      <ul className={styles.reservations}>
        {items.map((item, index) => (
          <li key={item.shortCode}>
            <div>
              <b>{item.passenger.firstName} {item.passenger.lastName}</b>
              <small>{formatShortCode(item.shortCode)}{item.airportDetails?.flightNumber && ` · Vuelo ${item.airportDetails.flightNumber}`}</small>
              {index > 0 && removalHref && (
                <Link className={styles.remove} href={removalHref(item.shortCode)} aria-label={`Quitar reserva ${formatShortCode(item.shortCode)}`}>Quitar</Link>
              )}
            </div>
            <span>{money.format(item.totalCents / 100)}</span>
          </li>
        ))}
      </ul>
      <div className={styles.total}>
        <span>{registered ? "Total registrado" : "Total a registrar"}</span>
        <strong>{money.format(total / 100)}</strong>
      </div>
    </section>
  );
}

function PaymentProgress({ stage }: { stage: number }) {
  return (
    <ol className={styles.progress} aria-label="Pasos del pago">
      {["Reservas", "Datos del pago", "Confirmación"].map((label, index) => (
        <li key={label} aria-current={stage === index ? "step" : undefined} data-done={stage > index}>
          <span aria-hidden="true">{stage > index ? "✓" : index + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

export default async function RegisterReservationPaymentPage({ params, searchParams }: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ otra?: string | string[]; agregar?: string; paso?: string; registrado?: string; cobros?: string }>;
}) {
  const user = await getCurrentReservationsUserOrRedirect();
  const [{ code }, { otra, agregar, paso, registrado, cobros }] = await Promise.all([params, searchParams]);
  const reservation = await getAdminReservationByCode(code.toUpperCase());
  if (!reservation) notFound();

  const detailPath = `/admin/reservas/${reservation.code}`;
  const paymentPath = `${detailPath}/pago`;
  const vuelta = volverACobros(cobros);
  const contexto = vuelta && cobros ? { cobros } : undefined;
  const back = <Link className="ghost-button" href={vuelta ?? detailPath}>{vuelta ? "Volver a Contabilidad" : "Volver al detalle"}</Link>;
  const airport = reservation.bookingMode === "AIRPORT";

  if (airport && registrado === "1" && reservation.sharedTransfer && reservation.payment?.status === "APPROVED") {
    const group = [reservation, ...reservation.paidTogether];
    const shared = group.length > 1;
    const confirmation = group.length > 2 ? `Las ${group.length} reservas quedaron confirmadas.`
      : shared ? "Ambas reservas quedaron confirmadas." : "La reserva quedó confirmada.";
    const receiptCode = reservation.payment.receiptBlobPathname ? reservation.code : reservation.paidTogether.find((member) => member.hasReceipt)?.code;
    return (
      <AdminShell title="Registrar pago" eyebrow={formatShortCode(reservation.shortCode)} role={user.role} action={back}>
        <div className={styles.flow}>
          <PaymentProgress stage={2} />
          <div className={styles.layout}>
            <PaymentSummary items={group} currency={reservation.currency} registered />
            <section className={`${styles.card} ${styles.success}`} aria-labelledby="payment-registered-heading">
              <span className={styles.successMark} aria-hidden="true">✓</span>
              <div>
                <h2 id="payment-registered-heading">{shared ? "Transferencia registrada" : "Pago registrado"}</h2>
                <p role="status">{group.every((member) => member.status === "CONFIRMED") ? confirmation : "El pago figura registrado."}</p>
              </div>
              <dl className={styles.resultDetails}>
                {reservation.payment.method && <div><dt>Forma de pago</dt><dd>{reservation.payment.method}</dd></div>}
                <div><dt>Comprobante</dt><dd>{receiptCode ? (
                  <a className="table-link" href={`/admin/reservas/${receiptCode}/comprobante`} target="_blank" rel="noreferrer">
                    {shared ? "Ver comprobante compartido" : "Ver comprobante"}
                  </a>
                ) : "Sin comprobante adjunto"}</dd></div>
              </dl>
              <div className={styles.actions}>
                {group.map((member, index) => (
                  <Link key={member.code} className={index === 0 ? "button" : "ghost-button"} href={`/admin/reservas/${member.code}`}>
                    Ver reserva {formatShortCode(member.shortCode)}
                  </Link>
                ))}
              </div>
            </section>
          </div>
        </div>
      </AdminShell>
    );
  }

  if (!canRegisterManualPayment(reservation.status, reservation.totalCents, reservation.payment)) redirect(vuelta ?? detailPath);

  if (!airport) {
    return (
      <AdminShell title="Registrar pago" eyebrow={formatShortCode(reservation.shortCode)} role={user.role} action={back}>
        <div className={`${styles.flow} ${styles.layout}`}>
          <PaymentSummary items={[reservation]} currency={reservation.currency} />
          <section className={styles.card}>
            <h2>Datos del pago</h2>
            <RegistrarPagoForm code={reservation.code} totalCents={reservation.totalCents}
              currency={reservation.currency} cobros={contexto?.cobros} />
          </section>
        </div>
      </AdminShell>
    );
  }

  const otherCodes = (Array.isArray(otra) ? otra : otra ? [otra] : []).map((value) => value.trim().slice(0, 100)).filter(Boolean);
  const newCode = typeof agregar === "string" ? agregar.trim().slice(0, 100) : "";
  const readSelection = (codes: string[]) => findAirportPaymentReservations(reservation.code, codes).catch((error) => {
    if (error instanceof BookingError) return error;
    throw error;
  });
  const selection = newCode || otherCodes.length || paso === "pago"
    ? await readSelection(newCode ? [...otherCodes, newCode] : otherCodes) : null;
  const selectionError = selection instanceof BookingError ? selection.message : null;
  const available = selectionError && newCode && otherCodes.length ? await readSelection(otherCodes) : selection;
  const selected = Array.isArray(available) ? available : null;
  const selectedCodes = selected?.slice(1).map((item) => item.shortCode) ?? [];
  const reviewRequested = paso === "pago" || (paso === undefined && otherCodes.length > 0 && !newCode);
  const review = reviewRequested && !selectionError ? selected : null;
  const groupHref = (stage: "reservas" | "pago", codes = selectedCodes) => {
    const query = new URLSearchParams({ ...contexto, paso: stage });
    for (const code of codes) query.append("otra", code);
    return `${paymentPath}?${query}`;
  };
  const partnerCode = reservation.roundTripPartner?.shortCode;

  return (
    <AdminShell title="Registrar pago" eyebrow={formatShortCode(reservation.shortCode)} role={user.role} action={back}>
      <div className={styles.flow}>
        <PaymentProgress stage={review ? 1 : 0} />
        <div className={styles.layout}>
          <PaymentSummary items={selected ?? [reservation]} currency={reservation.currency}
            removalHref={review ? undefined : (code) => groupHref("reservas", selectedCodes.filter((selectedCode) => selectedCode !== code))} />
          {review ? (
            <section className={styles.card} aria-labelledby="payment-details-heading">
              <h2 id="payment-details-heading">Datos del pago</h2>
              {review.filter((item) => item.payment?.receiptBlobPathname).map((item) => (
                <div className={styles.existingReceipt} key={item.code}>
                  <div><b>Comprobante cargado</b><small>{item.payment?.receiptFileName ?? formatShortCode(item.shortCode)}</small></div>
                  <a className="table-link" href={`/admin/reservas/${item.code}/comprobante`} target="_blank" rel="noreferrer">Ver archivo</a>
                </div>
              ))}
              {review.length === 1 ? (
                <>
                  <RegistrarPagoForm code={reservation.code} totalCents={reservation.totalCents}
                    currency={reservation.currency} cobros={contexto?.cobros} />
                  <Link className="ghost-button" href={groupHref("reservas")}>Cambiar reservas</Link>
                </>
              ) : (
                <AirportPaymentForm key={review.map((item) => item.code).join("/")}
                  action={registerAirportPaymentAction.bind(null, review.map(({ code, totalCents, currency }) => ({ code, totalCents, currency })), contexto?.cobros)}
                  reservationCount={review.length} hasReceipt={review.some((item) => Boolean(item.payment?.receiptBlobPathname))}
                  backPath={groupHref("reservas")} />
              )}
            </section>
          ) : (
            <section className={styles.card} aria-labelledby="payment-reservations-heading">
              <h2 id="payment-reservations-heading">Elegí qué reservas cubre el pago</h2>
              {partnerCode && !selectedCodes.includes(partnerCode) && (
                <Link className={styles.roundTrip} href={groupHref("reservas", [...selectedCodes, partnerCode])}>
                  <span><b>Incluir el otro tramo de ida y vuelta</b><small>Reserva {formatShortCode(partnerCode)}</small></span>
                  <span aria-hidden="true">→</span>
                </Link>
              )}
              <form className={styles.lookup} action={paymentPath}>
                <input type="hidden" name="paso" value="reservas" />
                {contexto?.cobros && <input type="hidden" name="cobros" value={contexto?.cobros} />}
                {selectedCodes.map((code) => <input key={code} type="hidden" name="otra" value={code} />)}
                <label>Código de la otra reserva
                  <input name="agregar" defaultValue={selectionError ? newCode : ""} placeholder="Ej. ABCD-2345" required maxLength={100}
                    autoCapitalize="characters" spellCheck={false} aria-invalid={Boolean(selectionError) || undefined}
                    aria-describedby={selectionError ? "payment-reservation-error" : undefined} />
                </label>
                {selectionError && <p className={styles.error} id="payment-reservation-error" role="alert">{selectionError}</p>}
                <button className="ghost-button" type="submit">Agregar reserva</button>
              </form>
              <div className={styles.actions}>
                <Link className="button" href={groupHref("pago")}>{selectedCodes.length ? "Revisar pago" : "Continuar sólo con esta reserva"}</Link>
              </div>
            </section>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
